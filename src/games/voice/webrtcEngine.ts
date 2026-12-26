// Isolated WebRTC P2P Opus Voice Engine (Revision 21)
// - Auto-connects in listen-only (recvonly) mode when 2+ players are in the room
// - Upgrades answerer transceiver to sendrecv when local mic is live (both peers talk & listen reliably)
// - Single shared AudioContext (eliminates iOS/Android WebKit multi-context suspension bugs)
// - Dynamic server-supplied TURN + client VITE_TURN_* relay support for mobile 4G/5G NATs
// - Structured live VoiceDiagnostics for compact connecting/failure UI badge
// - Perceptual dBFS loudness normalization + Attack/Release envelope + 120 FPS rAF loop (zero React setState)
import {
  OPUS_TARGET_BITRATE_BPS,
  getDuckingGain,
  isVoiceSpeaking,
  normalizeDbLoudness,
  shouldAutoMuteForListening,
  stepAttackRelease,
  tuneOpusSdp,
  updateRfc3550Jitter,
} from './voiceMath';
import { createVoiceSignalTransport, type VoiceSignalTransport } from './voiceSignaling';
import type {
  PeerVoiceSnapshot,
  VoiceConnectionState,
  VoiceDiagnostics,
  VoiceIceServerConfig,
  VoiceMode,
  VoiceSessionSnapshot,
  VoiceSignalPacket,
} from './voiceTypes';

export interface VoiceFrameData {
  localLevel: number;
  remoteLevel: number;
  peerLevels: Record<string, number>;
  localMuted: boolean;
  speakerMuted: boolean;
  localIdleMs: number;
}

export type VoiceFrameListener = (frame: VoiceFrameData) => void;
export type VoiceDataListener = (fromUserId: string, payload: Record<string, unknown>) => void;

function hasTurnEntry(servers: VoiceIceServerConfig[]): boolean {
  return servers.some((s) =>
    (Array.isArray(s.urls) ? s.urls : [s.urls]).some((u) => /^turns?:/i.test(String(u)))
  );
}

function buildClientIceServers(): VoiceIceServerConfig[] {
  const servers: VoiceIceServerConfig[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ];
  const turnUrl = (import.meta.env.VITE_TURN_URL as string | undefined)?.trim();
  const turnUser = (import.meta.env.VITE_TURN_USERNAME as string | undefined)?.trim();
  const turnCred = (import.meta.env.VITE_TURN_CREDENTIAL as string | undefined)?.trim();
  if (turnUrl) {
    const urls = turnUrl
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean);
    if (urls.length > 0) {
      servers.push({
        urls,
        username: turnUser || undefined,
        credential: turnCred || undefined,
      });
    }
  }
  return servers;
}

function createInitialDiagnostics(hasTurnConfigured: boolean): VoiceDiagnostics {
  return {
    iceState: 'new',
    pcState: 'new',
    signalOk: true,
    signalError: null,
    candidatesSent: 0,
    candidatesReceived: 0,
    offersSent: 0,
    offersReceived: 0,
    hasRelayCandidate: false,
    hasTurnConfigured,
    lastSignalAt: null,
  };
}

export class WebRtcVoiceEngine {
  private readonly roomCode: string;
  private readonly currentUserId: string;
  private readonly onSnapshot: (snap: VoiceSessionSnapshot) => void;

  private transport: VoiceSignalTransport | null = null;
  private iceServers: VoiceIceServerConfig[];
  private configLoaded = false;

  private peers = new Map<string, RTCPeerConnection>();
  private audioSenders = new Map<string, RTCRtpSender>();
  private dataChannels = new Map<string, RTCDataChannel>();
  private dataListeners = new Set<VoiceDataListener>();
  private pendingIce = new Map<string, RTCIceCandidateInit[]>();
  private makingOffer = new Map<string, boolean>();
  private ignoreOffer = new Map<string, boolean>();
  private remoteAudioEls = new Map<string, HTMLAudioElement>();
  private audioContainer: HTMLDivElement | null = null;
  private remoteSnapshots: Record<string, PeerVoiceSnapshot> = {};

  // Single shared AudioContext avoids WebKit multi-context suspension/starvation
  private sharedCtx: AudioContext | null = null;
  private localAnalyser: AnalyserNode | null = null;
  private localData: Uint8Array<ArrayBuffer> | null = null;
  private remoteAnalysers = new Map<
    string,
    { source: MediaStreamAudioSourceNode; analyser: AnalyserNode; data: Uint8Array<ArrayBuffer> }
  >();

  private localStream: MediaStream | null = null;
  private connectionState: VoiceConnectionState = 'idle';
  private mode: VoiceMode = 'muted';
  private speakerMuted = false;
  private pttPressed = false;
  private listeningAutoMuted = false;
  private lastKnownPeers: string[] = [];

  private localLevel = 0;
  private remoteLevel = 0;
  private peerLevels: Record<string, number> = {};
  private lastLocalSpeechAt = 0;
  private frameListeners = new Set<VoiceFrameListener>();

  private localSpeaking = false;
  private rttMs: number | null = null;
  private jitterMs = 0;
  private errorHint: string | null = null;
  private diagnostics: VoiceDiagnostics;

  private rafId: number | null = null;
  private lastFrameAt = 0;
  private statsTimer: number | null = null;
  private retryTimer: number | null = null;
  private disposed = false;

  constructor(params: {
    roomCode: string;
    currentUserId: string;
    onSnapshot: (snap: VoiceSessionSnapshot) => void;
  }) {
    this.roomCode = params.roomCode;
    this.currentUserId = params.currentUserId;
    this.onSnapshot = params.onSnapshot;
    this.iceServers = buildClientIceServers();
    this.diagnostics = createInitialDiagnostics(hasTurnEntry(this.iceServers));
  }

  public getLocalMicLevel(): number {
    return this.localLevel;
  }

  public getRemoteSpeakerLevel(): number {
    return this.speakerMuted ? 0 : this.remoteLevel;
  }

  public getPeerLevel(userId: string): number {
    if (userId === this.currentUserId) return this.localLevel;
    return this.speakerMuted ? 0 : Number(this.peerLevels[userId] || 0);
  }

  public subscribeVoiceFrames(listener: VoiceFrameListener): () => void {
    this.frameListeners.add(listener);
    listener({
      localLevel: this.localLevel,
      remoteLevel: this.getRemoteSpeakerLevel(),
      peerLevels: this.peerLevels,
      localMuted: this.isEffectivelyMuted(),
      speakerMuted: this.speakerMuted,
      localIdleMs: this.getLocalIdleMs(),
    });
    this.ensureRafState();
    return () => {
      this.frameListeners.delete(listener);
      this.ensureRafState();
    };
  }

  public isDataChannelOpen(): boolean {
    for (const ch of this.dataChannels.values()) {
      if (ch.readyState === 'open') return true;
    }
    return false;
  }

  public sendDataMessage(payload: Record<string, unknown>): boolean {
    let serialized: string;
    try {
      serialized = JSON.stringify(payload);
    } catch {
      return false;
    }
    let sent = false;
    for (const ch of this.dataChannels.values()) {
      if (ch.readyState === 'open') {
        try {
          ch.send(serialized);
          sent = true;
        } catch {
          // ignore transient channel error
        }
      }
    }
    return sent;
  }

  public subscribeDataMessages(listener: VoiceDataListener): () => void {
    this.dataListeners.add(listener);
    return () => {
      this.dataListeners.delete(listener);
    };
  }

  /**
   * Returns a cloned MediaStreamTrack from the live WebRTC mic stream (iOS WebKit safe)
   * so game cartridges can record speech snippets without cutting the lobby/in-game call.
   */
  public cloneLocalMicTrack(): MediaStreamTrack | null {
    const track = this.localStream?.getAudioTracks?.()[0];
    if (!track || track.readyState !== 'live') return null;
    try {
      return track.clone();
    } catch {
      return null;
    }
  }

  private registerDataChannel(peerUserId: string, channel: RTCDataChannel): void {
    const existing = this.dataChannels.get(peerUserId);
    if (existing && existing !== channel) {
      try {
        existing.close();
      } catch {
        // ignore
      }
    }
    this.dataChannels.set(peerUserId, channel);
    channel.onmessage = (ev) => {
      if (typeof ev.data !== 'string' || this.dataListeners.size === 0) return;
      try {
        const parsed = JSON.parse(ev.data) as Record<string, unknown>;
        if (!parsed || typeof parsed !== 'object') return;
        for (const listener of this.dataListeners) {
          listener(peerUserId, parsed);
        }
      } catch {
        // ignore malformed data packet
      }
    };
    channel.onclose = () => {
      if (this.dataChannels.get(peerUserId) === channel) {
        this.dataChannels.delete(peerUserId);
      }
    };
    channel.onerror = () => {
      // ignore transient datachannel error
    };
  }

  private ensureAudioContainer(): HTMLDivElement | null {
    if (typeof document === 'undefined') return null;
    if (!this.audioContainer) {
      const div = document.createElement('div');
      div.setAttribute('data-voice-audio-sink', this.roomCode);
      div.style.position = 'fixed';
      div.style.width = '1px';
      div.style.height = '1px';
      div.style.opacity = '0';
      div.style.pointerEvents = 'none';
      div.style.overflow = 'hidden';
      document.body.appendChild(div);
      this.audioContainer = div;
    }
    return this.audioContainer;
  }

  private ensureSharedAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.sharedCtx) {
        this.sharedCtx = new AudioCtx();
      }
      if (this.sharedCtx.state === 'suspended') {
        this.sharedCtx.resume().catch(() => {});
      }
      return this.sharedCtx;
    } catch {
      return null;
    }
  }

  /** Must be called inside a user gesture handler on iOS/Android WebKit to unlock audio output & analyser. */
  public unlockAudio(): void {
    const ctx = this.ensureSharedAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    for (const el of this.remoteAudioEls.values()) {
      el.muted = this.speakerMuted;
      if (!this.speakerMuted && el.paused) {
        el.play().catch(() => {});
      }
    }
  }

  private isEffectivelyMuted(): boolean {
    return (
      this.listeningAutoMuted ||
      this.mode === 'muted' ||
      (this.mode === 'ptt' && !this.pttPressed)
    );
  }

  private getLocalIdleMs(): number {
    if (this.lastLocalSpeechAt <= 0) return 9999;
    return Math.max(0, Date.now() - this.lastLocalSpeechAt);
  }

  public getSnapshot(): VoiceSessionSnapshot {
    const peerList = Object.values(this.remoteSnapshots);
    const anyRemoteSpeaking = peerList.some((p) => p.isSpeaking);
    const peerConnectedCount = peerList.filter((p) => p.connected).length;
    return {
      connectionState: this.connectionState,
      mode: this.mode,
      speakerMuted: this.speakerMuted,
      pttPressed: this.pttPressed,
      localEnergy: this.localLevel,
      localSpeaking: this.localSpeaking,
      remotePeers: { ...this.remoteSnapshots },
      peerConnectedCount,
      rttMs: this.rttMs,
      jitterMs: this.jitterMs,
      audioDuckGain: getDuckingGain(this.localSpeaking || anyRemoteSpeaking),
      errorHint: this.errorHint,
      signalingMode: this.transport?.mode || 'local',
      diagnostics: { ...this.diagnostics },
    };
  }

  private emit(): void {
    if (this.disposed) return;
    this.onSnapshot(this.getSnapshot());
  }

  private updatePollingSpeed(): void {
    if (!this.transport) return;
    const peerCount = this.lastKnownPeers.length;
    const connectedCount = Object.values(this.remoteSnapshots).filter((p) => p.connected).length;
    const needFast = peerCount > 0 && connectedCount < peerCount;
    this.transport.setFastPolling(needFast);
  }

  private applyMicTrackState(): void {
    if (!this.localStream) return;
    const shouldTransmit = !this.isEffectivelyMuted();
    for (const track of this.localStream.getAudioTracks()) {
      track.enabled = shouldTransmit;
    }
    if (!shouldTransmit) {
      this.localLevel = 0;
      if (this.localSpeaking) {
        this.localSpeaking = false;
      }
    }
    this.notifyFrameListeners();
    this.ensureRafState();
  }

  private notifyFrameListeners(): void {
    if (this.frameListeners.size === 0) return;
    const frame: VoiceFrameData = {
      localLevel: this.localLevel,
      remoteLevel: this.getRemoteSpeakerLevel(),
      peerLevels: this.peerLevels,
      localMuted: this.isEffectivelyMuted(),
      speakerMuted: this.speakerMuted,
      localIdleMs: this.getLocalIdleMs(),
    };
    for (const listener of this.frameListeners) {
      listener(frame);
    }
  }

  private shouldRunRaf(): boolean {
    if (this.disposed) return false;
    if (typeof window === 'undefined' || typeof document === 'undefined') return false;
    if (document.visibilityState === 'hidden') return false;
    const hasLocal = !this.isEffectivelyMuted() && Boolean(this.localAnalyser);
    const hasRemote = !this.speakerMuted && this.remoteAnalysers.size > 0;
    const stillDecaying = this.localLevel > 0.004 || this.remoteLevel > 0.004;
    return hasLocal || hasRemote || stillDecaying;
  }

  public syncVisibility(): void {
    this.ensureRafState();
  }

  private ensureRafState(): void {
    if (this.shouldRunRaf()) {
      if (this.rafId === null) {
        this.rafId = window.requestAnimationFrame(this.tickFrame);
      }
    } else if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private readonly tickFrame = (): void => {
    this.rafId = null;
    if (this.disposed) return;

    // Throttle visual level metering to ~26 FPS (>=38ms) to keep mobile WebViews cool
    const perfNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (perfNow - this.lastFrameAt < 38) {
      if (this.shouldRunRaf()) {
        this.rafId = window.requestAnimationFrame(this.tickFrame);
      }
      return;
    }
    this.lastFrameAt = perfNow;

    let discreteDirty = false;
    const now = Date.now();

    let targetLocal = 0;
    if (!this.isEffectivelyMuted() && this.localAnalyser && this.localData) {
      targetLocal = normalizeDbLoudness(this.computeRms(this.localAnalyser, this.localData));
    }
    this.localLevel = stepAttackRelease(this.localLevel, targetLocal);
    if (this.localLevel >= 0.08) {
      this.lastLocalSpeechAt = now;
    }

    const nextLocalSpeaking = isVoiceSpeaking(this.localLevel * 0.25, this.localSpeaking);
    if (nextLocalSpeaking !== this.localSpeaking) {
      this.localSpeaking = nextLocalSpeaking;
      discreteDirty = true;
    }

    let maxRemote = 0;
    for (const [uid, entry] of this.remoteAnalysers.entries()) {
      const targetRemote = this.speakerMuted
        ? 0
        : normalizeDbLoudness(this.computeRms(entry.analyser, entry.data));
      const nextPeerLevel = stepAttackRelease(this.peerLevels[uid] || 0, targetRemote);
      this.peerLevels[uid] = nextPeerLevel;
      if (nextPeerLevel > maxRemote) maxRemote = nextPeerLevel;

      const prevSnap = this.remoteSnapshots[uid];
      if (prevSnap) {
        const nextPeerSpeaking = isVoiceSpeaking(nextPeerLevel * 0.25, prevSnap.isSpeaking);
        if (nextPeerSpeaking !== prevSnap.isSpeaking) {
          this.remoteSnapshots[uid] = {
            ...prevSnap,
            energy: nextPeerLevel,
            isSpeaking: nextPeerSpeaking,
          };
          discreteDirty = true;
        }
      }
    }
    this.remoteLevel = stepAttackRelease(this.remoteLevel, maxRemote);

    this.notifyFrameListeners();

    if (discreteDirty) {
      this.emit();
    }

    if (this.shouldRunRaf()) {
      this.rafId = window.requestAnimationFrame(this.tickFrame);
    }
  };

  private ensureTransport(): VoiceSignalTransport {
    if (!this.transport) {
      this.transport = createVoiceSignalTransport({
        roomCode: this.roomCode,
        currentUserId: this.currentUserId,
      });
      this.transport.start(
        (pkt) => {
          this.diagnostics.lastSignalAt = Date.now();
          this.handleIncomingSignal(pkt).catch(() => {});
        },
        (ok, err) => {
          const changed = this.diagnostics.signalOk !== ok || this.diagnostics.signalError !== err;
          this.diagnostics.signalOk = ok;
          this.diagnostics.signalError = err;
          if (changed) this.emit();
        }
      );
      this.startStatsLoop();
      this.startRetryLoop();
    }
    return this.transport;
  }

  private async ensureIceConfig(): Promise<void> {
    if (this.configLoaded || !this.transport) return;
    this.configLoaded = true;
    const remoteCfg = await this.transport.fetchConfig();
    if (remoteCfg && Array.isArray(remoteCfg.iceServers) && remoteCfg.iceServers.length > 0) {
      // Merge server TURN entries while preserving client VITE_TURN_* fallback if set
      const hasClientTurn = hasTurnEntry(this.iceServers);
      const hasServerTurn = remoteCfg.hasTurn || hasTurnEntry(remoteCfg.iceServers);
      if (hasServerTurn || !hasClientTurn) {
        this.iceServers = remoteCfg.iceServers;
        this.diagnostics.hasTurnConfigured = hasServerTurn;
        this.emit();
      }
    }
  }

  /**
   * Auto-starts signaling & receive-only WebRTC link whenever 2+ players are in the room
   * so silent listeners can hear speakers immediately without being prompted for mic access.
   */
  public async ensureSignaling(peerUserIds: string[]): Promise<void> {
    if (this.disposed) return;
    const targets = Array.from(
      new Set(peerUserIds.filter((id) => id && id !== this.currentUserId))
    );
    this.lastKnownPeers = targets;
    if (targets.length === 0) return;

    const transport = this.ensureTransport();
    await this.ensureIceConfig();

    if (transport.mode === 'local') {
      this.emit();
      return;
    }

    if (this.connectionState === 'idle') {
      this.connectionState = 'connecting';
      this.emit();
    }

    this.updatePollingSpeed();
    await this.syncPeers(targets);
  }

  public async connect(peerUserIds: string[]): Promise<void> {
    if (this.disposed) return;
    this.lastKnownPeers = Array.from(
      new Set(peerUserIds.filter((id) => id && id !== this.currentUserId))
    );

    if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.connectionState = 'unsupported';
      this.errorHint = 'Microphone unavailable in this browser.';
      this.emit();
      return;
    }

    // Create/resume shared AudioContext synchronously inside user gesture (iOS WebKit rule)
    this.ensureSharedAudioContext();

    if (this.localStream) {
      this.applyMicTrackState();
      await this.ensureSignaling(this.lastKnownPeers);
      this.emit();
      return;
    }

    this.connectionState = 'connecting';
    this.errorHint = null;
    this.emit();

    try {
      this.localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
        video: false,
      });
      this.setupLocalAnalyser(this.localStream);
      this.lastLocalSpeechAt = Date.now();
      this.applyMicTrackState();

      this.ensureTransport();
      await this.ensureIceConfig();

      // Upgrade all existing receive-only peer connections to bidirectional sendrecv
      const micTrack = this.localStream.getAudioTracks()[0];
      if (micTrack) {
        for (const [peerId, pc] of this.peers.entries()) {
          await this.attachLocalTrackToPeer(peerId, pc, micTrack);
          await this.sendOffer(peerId, pc);
        }
      }

      if (this.lastKnownPeers.length === 0 || Object.values(this.remoteSnapshots).some((p) => p.connected)) {
        this.connectionState = 'connected';
      } else if (this.transport?.mode === 'local') {
        this.connectionState = 'connected';
      }
      this.ensureRafState();
      this.emit();

      await this.syncPeers(this.lastKnownPeers);
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        this.connectionState = 'permission_denied';
        this.errorHint = 'Allow microphone access in Telegram or browser settings.';
      } else {
        this.connectionState = 'error';
        this.errorHint = 'Could not start microphone. Tap Mic to retry.';
      }
      this.emit();
    }
  }

  public async retryConnection(): Promise<void> {
    if (this.disposed) return;
    this.unlockAudio();
    this.errorHint = null;
    this.diagnostics.signalOk = true;
    this.diagnostics.signalError = null;
    if (this.lastKnownPeers.length === 0) {
      this.emit();
      return;
    }
    this.connectionState = 'reconnecting';
    this.emit();
    const transport = this.ensureTransport();
    transport.setFastPolling(true);
    for (const peerId of this.lastKnownPeers) {
      this.closePeer(peerId);
    }
    await this.syncPeers(this.lastKnownPeers);
  }

  private async attachLocalTrackToPeer(
    peerId: string,
    pc: RTCPeerConnection,
    micTrack: MediaStreamTrack
  ): Promise<void> {
    const audioTransceiver = pc
      .getTransceivers()
      .find((t) => t.receiver.track?.kind === 'audio' || t.sender?.track?.kind === 'audio');
    if (audioTransceiver) {
      audioTransceiver.direction = 'sendrecv';
      await audioTransceiver.sender.replaceTrack(micTrack).catch(() => {});
      this.audioSenders.set(peerId, audioTransceiver.sender);
      return;
    }
    const existingSender = this.audioSenders.get(peerId);
    if (existingSender) {
      await existingSender.replaceTrack(micTrack).catch(() => {});
      return;
    }
    if (this.localStream) {
      const added = pc.addTrack(micTrack, this.localStream);
      this.audioSenders.set(peerId, added);
    }
  }

  public async syncPeers(peerUserIds: string[]): Promise<void> {
    if (this.disposed || !this.transport || this.transport.mode === 'local') return;
    const targets = Array.from(
      new Set(peerUserIds.filter((id) => id && id !== this.currentUserId))
    );
    this.lastKnownPeers = targets;

    // Close peers who left the room cleanly
    for (const existingId of Array.from(this.peers.keys())) {
      if (!targets.includes(existingId)) {
        this.closePeer(existingId);
      }
    }

    for (const targetId of targets) {
      if (!this.peers.has(targetId)) {
        const pc = this.createPeerConnection(targetId);
        // Deterministic numeric comparison avoids string sort quirks (e.g. '8' > '10')
        const myNum = Number(this.currentUserId);
        const theirNum = Number(targetId);
        const isOfferer =
          Number.isFinite(myNum) && Number.isFinite(theirNum)
            ? myNum < theirNum
            : this.currentUserId < targetId;
        if (isOfferer) {
          await this.sendOffer(targetId, pc);
        } else {
          await this.transport.send(targetId, 'ready', { ts: Date.now() });
        }
      }
    }
    this.updatePollingSpeed();
  }

  public async setMode(nextMode: VoiceMode, peerUserIds: string[] = []): Promise<void> {
    this.unlockAudio();
    this.mode = nextMode;
    this.pttPressed = false;
    if (nextMode !== 'muted') {
      await this.connect(peerUserIds);
    } else if (peerUserIds.length > 0) {
      await this.ensureSignaling(peerUserIds);
    }
    this.applyMicTrackState();
    this.emit();
  }

  public setPttPressed(pressed: boolean): void {
    this.unlockAudio();
    this.pttPressed = pressed;
    this.applyMicTrackState();
    this.emit();
  }

  public toggleSpeakerMuted(): void {
    this.unlockAudio();
    this.speakerMuted = !this.speakerMuted;
    for (const el of this.remoteAudioEls.values()) {
      el.muted = this.speakerMuted;
      if (!this.speakerMuted && el.paused) {
        el.play().catch(() => {});
      }
    }
    if (this.speakerMuted) {
      this.remoteLevel = 0;
    }
    this.notifyFrameListeners();
    this.ensureRafState();
    this.emit();
  }

  public setListeningClipActive(active: boolean): void {
    this.listeningAutoMuted = shouldAutoMuteForListening(active);
    this.applyMicTrackState();
    this.emit();
  }

  private async sendOffer(peerUserId: string, pc: RTCPeerConnection): Promise<void> {
    if (this.disposed || !this.transport || this.transport.mode === 'local') return;
    if (this.makingOffer.get(peerUserId)) return;
    try {
      this.makingOffer.set(peerUserId, true);
      const micTrack = this.localStream?.getAudioTracks()[0];
      if (micTrack) {
        await this.attachLocalTrackToPeer(peerUserId, pc, micTrack);
      }
      const offer = await pc.createOffer({ offerToReceiveAudio: true });
      const tunedSdp = tuneOpusSdp(offer.sdp || '', OPUS_TARGET_BITRATE_BPS);
      await pc.setLocalDescription({ type: 'offer', sdp: tunedSdp });
      const ok = await this.transport.send(peerUserId, 'offer', {
        type: 'offer',
        sdp: tunedSdp,
      });
      if (ok) {
        this.diagnostics.offersSent += 1;
        this.emit();
      }
    } catch {
      // retry loop will recover cleanly
    } finally {
      this.makingOffer.set(peerUserId, false);
    }
  }

  private createPeerConnection(peerUserId: string): RTCPeerConnection {
    const pc = new RTCPeerConnection({
      iceServers: this.iceServers,
      iceCandidatePoolSize: 4,
      iceTransportPolicy: 'all',
    });
    this.peers.set(peerUserId, pc);
    this.pendingIce.set(peerUserId, []);
    this.remoteSnapshots[peerUserId] = {
      userId: peerUserId,
      energy: 0,
      isSpeaking: false,
      connected: false,
    };
    this.peerLevels[peerUserId] = 0;

    // Negotiate audio transceiver right away so listeners hear speakers without mic prompt
    const micTrack = this.localStream?.getAudioTracks()[0];
    if (micTrack && this.localStream) {
      const sender = pc.addTrack(micTrack, this.localStream);
      this.audioSenders.set(peerUserId, sender);
    } else {
      const transceiver = pc.addTransceiver('audio', { direction: 'recvonly' });
      this.audioSenders.set(peerUserId, transceiver.sender);
    }

    // Additive P2P DataChannel ('vox-sync') for low-latency typing/phase sync
    try {
      const myNum = Number(this.currentUserId);
      const theirNum = Number(peerUserId);
      const isOfferer =
        Number.isFinite(myNum) && Number.isFinite(theirNum)
          ? myNum < theirNum
          : this.currentUserId < peerUserId;
      if (isOfferer && typeof pc.createDataChannel === 'function') {
        const ch = pc.createDataChannel('vox-sync', { ordered: true });
        this.registerDataChannel(peerUserId, ch);
      }
      pc.ondatachannel = (ev) => {
        if (ev.channel?.label === 'vox-sync') {
          this.registerDataChannel(peerUserId, ev.channel);
        }
      };
    } catch {
      // keep voice link working even if DataChannel creation fails
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        if (ev.candidate.type === 'relay') {
          this.diagnostics.hasRelayCandidate = true;
        }
        this.transport
          ?.send(peerUserId, 'ice', ev.candidate.toJSON() as Record<string, unknown>)
          .then((ok) => {
            if (ok) {
              this.diagnostics.candidatesSent += 1;
            }
          })
          .catch(() => {});
      }
    };

    pc.oniceconnectionstatechange = () => {
      const iceState = pc.iceConnectionState;
      this.diagnostics.iceState = iceState;
      if (iceState === 'failed') {
        this.connectionState = 'reconnecting';
        try {
          pc.restartIce?.();
        } catch {
          // ignore
        }
        const myNum = Number(this.currentUserId);
        const theirNum = Number(peerUserId);
        const isOfferer =
          Number.isFinite(myNum) && Number.isFinite(theirNum)
            ? myNum < theirNum
            : this.currentUserId < peerUserId;
        if (isOfferer) {
          this.sendOffer(peerUserId, pc).catch(() => {});
        }
      } else if (iceState === 'connected' || iceState === 'completed') {
        this.connectionState = 'connected';
        this.errorHint = null;
      }
      this.updatePollingSpeed();
      this.emit();
    };

    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      this.diagnostics.pcState = state;
      const prev = this.remoteSnapshots[peerUserId] || {
        userId: peerUserId,
        energy: 0,
        isSpeaking: false,
        connected: false,
      };
      this.remoteSnapshots[peerUserId] = {
        ...prev,
        connected: state === 'connected',
      };
      if (state === 'failed' || state === 'disconnected') {
        this.connectionState = 'reconnecting';
      } else if (state === 'connected') {
        this.connectionState = 'connected';
        this.errorHint = null;
      }
      this.updatePollingSpeed();
      this.ensureRafState();
      this.emit();
    };

    pc.ontrack = (ev) => {
      const stream = ev.streams[0] || new MediaStream([ev.track]);
      let audioEl = this.remoteAudioEls.get(peerUserId);
      if (!audioEl) {
        audioEl = document.createElement('audio');
        audioEl.autoplay = true;
        audioEl.setAttribute('playsinline', 'true');
        audioEl.setAttribute('webkit-playsinline', 'true');
        audioEl.volume = 1;
        this.ensureAudioContainer()?.appendChild(audioEl);
        this.remoteAudioEls.set(peerUserId, audioEl);
      }
      audioEl.srcObject = stream;
      audioEl.muted = this.speakerMuted;
      audioEl.play().catch(() => {});
      this.setupRemoteAnalyser(peerUserId, stream);
      this.ensureRafState();
      this.emit();
    };

    return pc;
  }

  private async flushPendingIce(peerUserId: string, pc: RTCPeerConnection): Promise<void> {
    const queue = this.pendingIce.get(peerUserId);
    if (!queue || queue.length === 0) return;
    this.pendingIce.set(peerUserId, []);
    for (const candidate of queue) {
      await pc.addIceCandidate(candidate).catch(() => {});
    }
  }

  private isPolitePeer(peerUserId: string): boolean {
    const myNum = Number(this.currentUserId);
    const theirNum = Number(peerUserId);
    if (Number.isFinite(myNum) && Number.isFinite(theirNum)) {
      return myNum > theirNum;
    }
    return this.currentUserId > peerUserId;
  }

  private async handleIncomingSignal(pkt: VoiceSignalPacket): Promise<void> {
    if (this.disposed) return;
    const fromId = pkt.senderUserId;
    if (pkt.signalType === 'leave') {
      this.closePeer(fromId);
      this.updatePollingSpeed();
      this.emit();
      return;
    }

    const pc = this.peers.get(fromId) || this.createPeerConnection(fromId);
    const polite = this.isPolitePeer(fromId);

    if (pkt.signalType === 'ready') {
      if (pc.connectionState !== 'connected') {
        await this.sendOffer(fromId, pc);
      }
      return;
    }

    if (pkt.signalType === 'offer' && typeof pkt.data.sdp === 'string') {
      this.diagnostics.offersReceived += 1;
      const offerCollision =
        Boolean(this.makingOffer.get(fromId)) || pc.signalingState !== 'stable';
      const shouldIgnore = !polite && offerCollision;
      this.ignoreOffer.set(fromId, shouldIgnore);
      if (shouldIgnore) return;

      if (offerCollision && polite) {
        await pc.setLocalDescription({ type: 'rollback' }).catch(() => {});
      }
      await pc.setRemoteDescription({ type: 'offer', sdp: pkt.data.sdp });
      await this.flushPendingIce(fromId, pc);

      // CRITICAL FIX: upgrade answerer transceiver to sendrecv if local mic is already live
      const micTrack = this.localStream?.getAudioTracks()[0];
      if (micTrack) {
        await this.attachLocalTrackToPeer(fromId, pc, micTrack);
      }

      const answer = await pc.createAnswer();
      const tunedSdp = tuneOpusSdp(answer.sdp || '', OPUS_TARGET_BITRATE_BPS);
      await pc.setLocalDescription({ type: 'answer', sdp: tunedSdp });
      await this.transport?.send(fromId, 'answer', { type: 'answer', sdp: tunedSdp });
      this.emit();
      return;
    }

    if (pkt.signalType === 'answer' && typeof pkt.data.sdp === 'string') {
      if (pc.signalingState === 'have-local-offer') {
        await pc.setRemoteDescription({ type: 'answer', sdp: pkt.data.sdp });
        await this.flushPendingIce(fromId, pc);
      }
      return;
    }

    if (pkt.signalType === 'ice' && pkt.data.candidate) {
      this.diagnostics.candidatesReceived += 1;
      const candidateInit = pkt.data as unknown as RTCIceCandidateInit;
      if (pc.remoteDescription && pc.remoteDescription.type) {
        await pc.addIceCandidate(candidateInit).catch(() => {});
      } else {
        const list = this.pendingIce.get(fromId) || [];
        list.push(candidateInit);
        this.pendingIce.set(fromId, list.slice(-40));
      }
    }
  }

  private setupLocalAnalyser(stream: MediaStream): void {
    try {
      const ctx = this.ensureSharedAudioContext();
      if (!ctx) return;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.2;
      source.connect(analyser);
      this.localAnalyser = analyser;
      this.localData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    } catch {
      // ignore
    }
  }

  private setupRemoteAnalyser(peerUserId: string, stream: MediaStream): void {
    try {
      const ctx = this.ensureSharedAudioContext();
      if (!ctx) return;
      const prev = this.remoteAnalysers.get(peerUserId);
      if (prev) {
        try {
          prev.source.disconnect();
        } catch {
          // ignore
        }
      }
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.2;
      source.connect(analyser);
      this.remoteAnalysers.set(peerUserId, {
        source,
        analyser,
        data: new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount)),
      });
    } catch {
      // ignore
    }
  }

  private computeRms(analyser: AnalyserNode, buf: Uint8Array<ArrayBuffer>): number {
    analyser.getByteTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i += 1) {
      const norm = (buf[i] - 128) / 128;
      sum += norm * norm;
    }
    return Math.sqrt(sum / buf.length);
  }

  private startRetryLoop(): void {
    if (this.retryTimer !== null) return;
    this.retryTimer = window.setInterval(() => {
      if (this.disposed || !this.transport || this.transport.mode === 'local') return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      for (const peerId of this.lastKnownPeers) {
        const pc = this.peers.get(peerId);
        if (!pc) continue;
        if (pc.connectionState !== 'connected' && pc.connectionState !== 'connecting') {
          if (this.isPolitePeer(peerId)) {
            this.transport.send(peerId, 'ready', { ts: Date.now() }).catch(() => {});
          } else {
            this.sendOffer(peerId, pc).catch(() => {});
          }
        }
      }
    }, 5500);
  }

  private startStatsLoop(): void {
    this.stopStatsLoop();
    this.statsTimer = window.setInterval(async () => {
      const firstPc = this.peers.values().next().value as RTCPeerConnection | undefined;
      if (!firstPc) return;
      try {
        const stats = await firstPc.getStats();
        let nextRtt: number | null = this.rttMs;
        let nextJitter = this.jitterMs;
        let relayActive = this.diagnostics.hasRelayCandidate;
        stats.forEach((report) => {
          if (report.type === 'candidate-pair' && report.state === 'succeeded') {
            if (typeof report.currentRoundTripTime === 'number') {
              nextRtt = Math.round(report.currentRoundTripTime * 1000);
            }
          }
          if (report.type === 'local-candidate' && report.candidateType === 'relay') {
            relayActive = true;
          }
          if (report.type === 'inbound-rtp' && report.kind === 'audio') {
            if (typeof report.jitter === 'number') {
              nextJitter = updateRfc3550Jitter(nextJitter, report.jitter * 1000);
            }
          }
        });
        if (
          nextRtt !== this.rttMs ||
          nextJitter !== this.jitterMs ||
          relayActive !== this.diagnostics.hasRelayCandidate
        ) {
          this.rttMs = nextRtt;
          this.jitterMs = nextJitter;
          this.diagnostics.hasRelayCandidate = relayActive;
          this.emit();
        }
      } catch {
        // ignore stats error
      }
    }, 5000);
  }

  private stopStatsLoop(): void {
    if (this.statsTimer !== null) {
      window.clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
  }

  private closePeer(peerUserId: string): void {
    const pc = this.peers.get(peerUserId);
    if (pc) {
      try {
        pc.close();
      } catch {
        // ignore
      }
      this.peers.delete(peerUserId);
    }
    this.audioSenders.delete(peerUserId);
    const ch = this.dataChannels.get(peerUserId);
    if (ch) {
      try {
        ch.close();
      } catch {
        // ignore
      }
      this.dataChannels.delete(peerUserId);
    }
    this.pendingIce.delete(peerUserId);
    this.makingOffer.delete(peerUserId);
    this.ignoreOffer.delete(peerUserId);
    const audioEl = this.remoteAudioEls.get(peerUserId);
    if (audioEl) {
      audioEl.srcObject = null;
      audioEl.remove();
      this.remoteAudioEls.delete(peerUserId);
    }
    const remoteAn = this.remoteAnalysers.get(peerUserId);
    if (remoteAn) {
      try {
        remoteAn.source.disconnect();
      } catch {
        // ignore
      }
      this.remoteAnalysers.delete(peerUserId);
    }
    delete this.remoteSnapshots[peerUserId];
    delete this.peerLevels[peerUserId];
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopStatsLoop();
    if (this.retryTimer !== null) {
      window.clearInterval(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.frameListeners.clear();
    this.dataListeners.clear();

    if (this.transport) {
      for (const peerId of this.peers.keys()) {
        this.transport.send(peerId, 'leave', {}).catch(() => {});
      }
      this.transport.stop();
      this.transport = null;
    }

    for (const peerId of Array.from(this.peers.keys())) {
      this.closePeer(peerId);
    }

    if (this.audioContainer) {
      this.audioContainer.remove();
      this.audioContainer = null;
    }

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      this.localStream = null;
    }

    if (this.sharedCtx) {
      this.sharedCtx.close().catch(() => {});
      this.sharedCtx = null;
    }

    this.localAnalyser = null;
    this.localData = null;
    this.connectionState = 'idle';
    this.localLevel = 0;
    this.remoteLevel = 0;
    this.localSpeaking = false;
  }
}
