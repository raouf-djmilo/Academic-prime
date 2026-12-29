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
    transportState: 'init',
    audioCtxState: 'none',
    audioPaused: false,
    txBytes: 0,
    rxBytes: 0,
    txDir: 'none',
    txCount: 0,
    speakerRoute: 'html_audio',
    lastError: null,
  };
}

export class WebRtcVoiceEngine {
  private readonly roomCode: string;
  private readonly currentUserId: string;
  private readonly onSnapshot: (snap: VoiceSessionSnapshot) => void;

  private transport: VoiceSignalTransport | null = null;
  private iceServers: VoiceIceServerConfig[];
  private configLoaded = false;
  private configPromise: Promise<void> | null = null;
  private pendingRenegotiate = new Set<string>();
  private retryAttempts = 0;

  private peers = new Map<string, RTCPeerConnection>();
  private audioSenders = new Map<string, RTCRtpSender>();
  private dataChannels = new Map<string, RTCDataChannel>();
  private dataListeners = new Set<VoiceDataListener>();
  private pendingIce = new Map<string, RTCIceCandidateInit[]>();
  private localIceCache = new Map<string, RTCIceCandidateInit[]>();
  private lastOfferResendAt = new Map<string, number>();
  private offerRecoveryAttempted = new Set<string>();
  private disconnectedTimers = new Map<string, number>();
  private makingOffer = new Map<string, boolean>();
  private ignoreOffer = new Map<string, boolean>();
  private remoteAudioEls = new Map<string, HTMLAudioElement>();
  private remoteStreams = new Map<string, MediaStream>();
  private remoteWebAudioOutputs = new Map<
    string,
    { source: MediaStreamAudioSourceNode; gain: GainNode }
  >();
  private useWebAudioSpeaker = false;
  private audioContainer: HTMLDivElement | null = null;
  private remoteSnapshots: Record<string, PeerVoiceSnapshot> = {};

  // Single shared AudioContext avoids WebKit multi-context suspension/starvation
  private sharedCtx: AudioContext | null = null;
  private localSource: MediaStreamAudioSourceNode | null = null;
  private localAnalyser: AnalyserNode | null = null;
  private localData: Uint8Array<ArrayBuffer> | null = null;
  private captureSuspendCount = 0;
  private micSuspendedForCapture = false;
  private micAutoPaused = false;
  private preCaptureMicState: {
    hadMicStream: boolean;
    mode: VoiceMode;
    pttPressed: boolean;
  } | null = null;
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
  private dcPeerLevels = new Map<string, { level: number; at: number }>();
  private statsPeerLevels = new Map<string, { level: number; at: number }>();
  private localStatsLevel = { level: 0, at: 0 };
  private lastVlSentAt = 0;
  private lastVlWasActive = false;
  private lastLocalSpeechAt = 0;
  private lastVoiceActivityAt = Date.now();
  private voiceIdlePaused = false;
  private lastCtxResumeAttemptAt = 0;
  private frameListeners = new Set<VoiceFrameListener>();

  private localSpeaking = false;
  private rttMs: number | null = null;
  private jitterMs = 0;
  private errorHint: string | null = null;
  private diagnostics: VoiceDiagnostics;

  private meterTimer: number | null = null;
  private meterFastMode = false;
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
    if (!track || track.readyState !== 'live' || !track.enabled || track.muted) return null;
    try {
      return track.clone();
    } catch {
      return null;
    }
  }

  /**
   * Exclusive Single-Mic Handoff for iOS WKWebView (Revision 37.1):
   * Temporarily detaches & stops the WebRTC mic track and pauses sharedCtx so
   * cartridge MediaRecorder runs in the exact same clean AVAudioSession state as Ghost Duel.
   */
  public markMicAutoPaused(paused: boolean): void {
    if (this.micAutoPaused === paused) return;
    this.micAutoPaused = paused;
    this.emit();
  }

  public async suspendLocalMicForCapture(): Promise<void> {
    if (this.disposed) return;
    this.captureSuspendCount += 1;
    this.micSuspendedForCapture = true;
    this.ensureRafState();
    if (this.captureSuspendCount > 1) return;

    const hadMicStream = Boolean(this.localStream && this.localStream.getAudioTracks().length > 0);
    this.preCaptureMicState = {
      hadMicStream,
      mode: this.mode,
      pttPressed: this.pttPressed,
    };

    try {
      this.localSource?.disconnect();
    } catch {
      // ignore
    }
    this.localSource = null;
    this.localAnalyser = null;
    this.localData = null;
    this.localLevel = 0;
    this.localSpeaking = false;

    const senderReplacements: Array<Promise<void>> = [];
    for (const sender of this.audioSenders.values()) {
      senderReplacements.push(sender.replaceTrack(null).catch(() => { }));
    }
    await Promise.all(senderReplacements);

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        try {
          track.enabled = false;
          track.stop();
        } catch {
          // ignore
        }
      }
      this.localStream = null;
    }

    if (this.sharedCtx && this.sharedCtx.state === 'running') {
      await this.sharedCtx.suspend().catch(() => { });
    }

    this.notifyFrameListeners();
    this.ensureRafState();
    this.emit();

    // Give iOS AVAudioSession 120ms to release the input route cleanly before getUserMedia()
    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, 120);
    });
  }

  /**
   * Restores the WebRTC mic track after cartridge recording finishes/cancels/unmounts,
   * preserving the exact prior mute/PTT state without prompting if the user never unmuted.
   */
  public async resumeLocalMicAfterCapture(): Promise<void> {
    if (this.captureSuspendCount > 0) {
      this.captureSuspendCount -= 1;
    }
    if (this.captureSuspendCount > 0) return;
    this.micSuspendedForCapture = false;

    const saved = this.preCaptureMicState;
    this.preCaptureMicState = null;

    if (this.disposed) return;

    if (this.sharedCtx && (this.sharedCtx.state as string) !== 'running' && (this.sharedCtx.state as string) !== 'closed') {
      await this.sharedCtx.resume().catch(() => { });
    }

    if (!saved?.hadMicStream || typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.ensureRafState();
      this.emit();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
        video: false,
      });
      if (this.disposed || this.captureSuspendCount > 0) {
        for (const t of stream.getTracks()) {
          try {
            t.stop();
          } catch {
            // ignore
          }
        }
        return;
      }
      this.localStream = stream;
      this.mode = saved.mode;
      this.pttPressed = false;
      this.setupLocalAnalyser(stream);
      this.applyMicTrackState();
      // Re-kick remote <audio> playback after iOS PlayAndRecord route switch during getUserMedia()
      this.ensureRemotePlayback();
      const micTrack = stream.getAudioTracks()[0];
      if (micTrack) {
        this.bindLocalTrackEndGuard(micTrack);
        const attaches: Array<Promise<void>> = [];
        for (const [peerId, pc] of this.peers.entries()) {
          const audioTx = this.findPrimaryAudioTransceiver(pc);
          const alreadySendRecv = audioTx?.currentDirection === 'sendrecv';
          attaches.push(
            this.attachLocalTrackToPeer(peerId, pc, micTrack).then(async () => {
              if (audioTx && !alreadySendRecv) {
                if (!this.isPolitePeer(peerId)) {
                  await this.sendOffer(peerId, pc);
                } else {
                  await this.transport?.send(peerId, 'ready', { ts: Date.now(), reason: 'mic_up' });
                }
              }
            })
          );
        }
        await Promise.all(attaches);
      }
      this.ensureRafState();
      this.emit();
    } catch {
      this.errorHint = 'Tap Mic to reconnect voice.';
      this.emit();
    }
  }

  private registerDataChannel(peerUserId: string, channel: RTCDataChannel): void {
    const uid = String(peerUserId);
    const existing = this.dataChannels.get(uid);
    if (existing && existing !== channel) {
      // Never tear down a healthy open DataChannel for a transient pending duplicate
      if (existing.readyState === 'open' && channel.readyState !== 'open') {
        return;
      }
      try {
        existing.close();
      } catch {
        // ignore
      }
    }
    this.dataChannels.set(uid, channel);
    channel.onopen = () => {
      this.ensureRafState();
      if (this.localLevel >= 0.045) {
        this.broadcastVoiceLevel(Math.round(Math.min(1, this.localLevel) * 100));
      }
    };
    channel.onmessage = (ev) => {
      if (typeof ev.data !== 'string') return;
      try {
        const parsed = JSON.parse(ev.data) as Record<string, unknown>;
        if (!parsed || typeof parsed !== 'object') return;
        // Dual-source voice energy sync packet ({ t: 'vl', l: 0..100 }) — intercepted before game listeners
        if (parsed.t === 'vl' && typeof parsed.l === 'number') {
          const lv = Math.max(0, Math.min(1, parsed.l / 100));
          this.dcPeerLevels.set(uid, { level: lv, at: Date.now() });
          if (lv > 0 || this.meterTimer === null) {
            this.ensureRafState();
          }
          return;
        }
        if (this.dataListeners.size === 0) return;
        for (const listener of this.dataListeners) {
          listener(uid, parsed);
        }
      } catch {
        // ignore malformed data packet
      }
    };
    channel.onclose = () => {
      if (this.dataChannels.get(uid) === channel) {
        this.dataChannels.delete(uid);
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
      div.setAttribute('aria-hidden', 'true');
      div.style.position = 'fixed';
      div.style.bottom = '0';
      div.style.left = '0';
      div.style.width = '0';
      div.style.height = '0';
      div.style.pointerEvents = 'none';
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
        this.sharedCtx.onstatechange = () => {
          this.diagnostics.audioCtxState = this.sharedCtx ? (this.sharedCtx.state as string) : 'none';
          if (this.sharedCtx && (this.sharedCtx.state as string) === 'running') {
            this.ensureRafState();
          }
          this.emit();
        };
      }
      // iOS WebKit uses non-standard 'interrupted' alongside 'suspended' after getUserMedia/backgrounding
      const ctxState = this.sharedCtx.state as string;
      this.diagnostics.audioCtxState = ctxState;
      if (ctxState !== 'running' && ctxState !== 'closed') {
        this.sharedCtx.resume().catch(() => { });
      }
      return this.sharedCtx;
    } catch {
      return null;
    }
  }

  /**
   * Switches speaker output between HTMLAudioElement (default) and WebAudio GainNode -> destination
   * (proven iOS 17/18 WKWebView workaround when <audio> WebRTC playback goes silent after getUserMedia).
   */
  public toggleSpeakerOutputRoute(): void {
    this.useWebAudioSpeaker = !this.useWebAudioSpeaker;
    this.diagnostics.speakerRoute = this.useWebAudioSpeaker ? 'web_audio' : 'html_audio';
    this.ensureSharedAudioContext();
    for (const [peerId, stream] of this.remoteStreams.entries()) {
      this.applySpeakerOutputRoute(peerId, stream);
    }
    this.unlockAudio();
    this.emit();
  }

  private applySpeakerOutputRoute(peerId: string, stream: MediaStream): void {
    const audioEl = this.remoteAudioEls.get(peerId);
    const prevWeb = this.remoteWebAudioOutputs.get(peerId);
    if (prevWeb) {
      try {
        prevWeb.source.disconnect();
        prevWeb.gain.disconnect();
      } catch {
        // ignore
      }
      this.remoteWebAudioOutputs.delete(peerId);
    }
    if (this.useWebAudioSpeaker) {
      if (audioEl) audioEl.muted = true;
      const ctx = this.ensureSharedAudioContext();
      if (ctx) {
        try {
          const source = ctx.createMediaStreamSource(stream);
          const gain = ctx.createGain();
          gain.gain.value = this.speakerMuted ? 0 : 1;
          source.connect(gain);
          gain.connect(ctx.destination);
          this.remoteWebAudioOutputs.set(peerId, { source, gain });
        } catch (err) {
          this.diagnostics.lastError = `wa:${err instanceof Error ? err.name.slice(0, 20) : 'err'}`;
        }
      }
    } else if (audioEl) {
      audioEl.muted = this.speakerMuted;
      audioEl.volume = 1;
      if (!this.speakerMuted && audioEl.srcObject) {
        audioEl.play().catch((err) => {
          this.diagnostics.lastError = `play:${err instanceof Error ? err.name.slice(0, 24) : 'blk'}`;
        });
      }
    }
  }

  private ensureRemotePlayback(): void {
    if (this.useWebAudioSpeaker) {
      for (const out of this.remoteWebAudioOutputs.values()) {
        out.gain.gain.value = this.speakerMuted ? 0 : 1;
      }
      if (this.diagnostics.audioPaused) {
        this.diagnostics.audioPaused = false;
        this.emit();
      }
      return;
    }
    let anyPaused = false;
    for (const el of this.remoteAudioEls.values()) {
      el.muted = this.speakerMuted;
      el.volume = 1;
      if (!this.speakerMuted && el.paused && el.srcObject) {
        anyPaused = true;
        el.play()
          .then(() => {
            if (this.diagnostics.audioPaused) {
              this.diagnostics.audioPaused = false;
              this.emit();
            }
          })
          .catch((err) => {
            this.diagnostics.audioPaused = true;
            this.diagnostics.lastError = `play:${err instanceof Error ? err.name.slice(0, 24) : 'blk'}`;
          });
      }
    }
    if (!anyPaused && this.diagnostics.audioPaused) {
      this.diagnostics.audioPaused = false;
      this.emit();
    }
  }

  /** Must be called inside a user gesture handler on iOS/Android WebKit to unlock audio output & analyser. */
  public unlockAudio(): void {
    const ctx = this.ensureSharedAudioContext();
    const ctxState = ctx ? (ctx.state as string) : 'closed';
    if (ctx && ctxState !== 'running' && ctxState !== 'closed') {
      ctx.resume().catch(() => { });
    }
    this.ensureRemotePlayback();
    this.ensureRafState();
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
      micAutoPaused: this.micAutoPaused,
      voiceIdlePaused: this.voiceIdlePaused,
      localEnergy: this.localLevel,
      localSpeaking: this.localSpeaking,
      remotePeers: { ...this.remoteSnapshots },
      peerConnectedCount,
      rttMs: this.rttMs,
      jitterMs: this.jitterMs,
      audioDuckGain: getDuckingGain(this.localSpeaking || anyRemoteSpeaking),
      errorHint: this.errorHint,
      signalingMode: this.transport?.mode || 'local',
      diagnostics: {
        ...this.diagnostics,
        transportState: this.transport?.getTransportState() || 'idle',
        audioCtxState: this.sharedCtx ? (this.sharedCtx.state as string) : 'none',
      },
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

  private shouldRunMeter(): boolean {
    if (this.disposed || this.micSuspendedForCapture) return false;
    if (typeof window === 'undefined' || typeof document === 'undefined') return false;
    if (document.visibilityState === 'hidden') return false;
    const now = Date.now();
    const hasLocal = !this.isEffectivelyMuted() && (Boolean(this.localAnalyser) || Boolean(this.localStream));
    const hasActiveRemoteSignal =
      !this.speakerMuted &&
      (Array.from(this.dcPeerLevels.values()).some((e) => e.level > 0.02 && now - e.at < 1200) ||
        Array.from(this.statsPeerLevels.values()).some((e) => e.level > 0.02 && now - e.at < 2400));
    const stillDecaying = this.localLevel > 0.004 || this.remoteLevel > 0.004 || this.lastVlWasActive;
    // True Idle Sleep (Rev 38.3): 0 ticks/sec when both players are muted or silent!
    return hasLocal || hasActiveRemoteSignal || stillDecaying;
  }

  public syncVisibility(): void {
    this.ensureRafState();
  }

  private clearMeterTimer(): void {
    if (this.meterTimer !== null) {
      window.clearInterval(this.meterTimer);
      this.meterTimer = null;
    }
    this.meterFastMode = false;
  }

  private ensureRafState(): void {
    if (!this.shouldRunMeter()) {
      this.clearMeterTimer();
      return;
    }
    const wantFast =
      this.localLevel > 0.025 ||
      this.remoteLevel > 0.025 ||
      this.lastVlWasActive ||
      Array.from(this.dcPeerLevels.values()).some((e) => e.level > 0.02 && Date.now() - e.at < 350);
    const intervalMs = wantFast ? 140 : 300;
    if (this.meterTimer !== null && this.meterFastMode === wantFast) return;
    this.clearMeterTimer();
    this.meterFastMode = wantFast;
    this.meterTimer = window.setInterval(this.tickFrame, intervalMs);
  }

  private sendVoiceLevelPacket(level01: number, now: number): void {
    const active = level01 >= 0.045;
    if (!active) {
      // Zero-Freeze Tail: send ONE final { t: 'vl', l: 0 } packet when speech drops to silence, then stop
      if (!this.lastVlWasActive) return;
      this.lastVlWasActive = false;
      this.broadcastVoiceLevel(0);
      this.lastVlSentAt = now;
      return;
    }
    if (now - this.lastVlSentAt < 70) return;
    this.lastVlWasActive = true;
    this.lastVlSentAt = now;
    this.broadcastVoiceLevel(Math.round(Math.min(1, level01) * 100));
  }

  private broadcastVoiceLevel(levelInt: number): void {
    const payload = JSON.stringify({ t: 'vl', l: levelInt });
    for (const ch of this.dataChannels.values()) {
      if (ch.readyState === 'open' && ch.bufferedAmount < 4096) {
        try {
          ch.send(payload);
        } catch {
          // ignore transient datachannel error
        }
      }
    }
  }

  private readonly tickFrame = (): void => {
    if (this.disposed || this.micSuspendedForCapture || !this.shouldRunMeter()) {
      this.clearMeterTimer();
      return;
    }

    let discreteDirty = false;
    const now = Date.now();

    // Throttled iOS AudioContext recovery if WebKit moved it to 'suspended'/'interrupted'
    if (
      this.sharedCtx &&
      (!this.isEffectivelyMuted() || this.remoteAnalysers.size > 0) &&
      now - this.lastCtxResumeAttemptAt >= 2000
    ) {
      const ctxState = this.sharedCtx.state as string;
      if (ctxState !== 'running' && ctxState !== 'closed') {
        this.lastCtxResumeAttemptAt = now;
        this.sharedCtx.resume().catch(() => { });
      }
    }

    let targetLocal = 0;
    if (!this.isEffectivelyMuted()) {
      const anLocal =
        this.localAnalyser && this.localData
          ? normalizeDbLoudness(this.computeRms(this.localAnalyser, this.localData))
          : 0;
      const stLocal =
        now - this.localStatsLevel.at < 1800 ? this.localStatsLevel.level : 0;
      targetLocal = Math.max(anLocal, stLocal);
    }
    this.localLevel = stepAttackRelease(this.localLevel, targetLocal);
    if (this.localLevel >= 0.08) {
      this.lastLocalSpeechAt = now;
      this.lastVoiceActivityAt = now;
    }
    this.sendVoiceLevelPacket(this.isEffectivelyMuted() ? 0 : this.localLevel, now);

    const nextLocalSpeaking = isVoiceSpeaking(this.localLevel * 0.25, this.localSpeaking);
    if (nextLocalSpeaking !== this.localSpeaking) {
      this.localSpeaking = nextLocalSpeaking;
      discreteDirty = true;
    }

    let maxRemote = 0;
    const peerIds = new Set<string>([
      ...this.remoteAnalysers.keys(),
      ...this.dcPeerLevels.keys(),
      ...this.statsPeerLevels.keys(),
    ]);
    for (const uid of peerIds) {
      let targetRemote = 0;
      if (!this.speakerMuted) {
        const entry = this.remoteAnalysers.get(uid);
        const anLevel = entry ? normalizeDbLoudness(this.computeRms(entry.analyser, entry.data)) : 0;
        const dcEntry = this.dcPeerLevels.get(uid);
        const dcLevel = dcEntry && now - dcEntry.at < 360 ? dcEntry.level : 0;
        const stEntry = this.statsPeerLevels.get(uid);
        const stLevel = stEntry && now - stEntry.at < 1800 ? stEntry.level : 0;
        targetRemote = Math.max(anLevel, dcLevel, stLevel);
      }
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
    if (this.remoteLevel >= 0.08) {
      this.lastVoiceActivityAt = now;
    }

    this.notifyFrameListeners();

    if (discreteDirty) {
      this.emit();
    }

    this.ensureRafState();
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
          this.handleIncomingSignal(pkt).catch((err) => {
            const rawMsg = err instanceof Error ? err.message : 'err';
            const compact = rawMsg
              .replace(/^Failed to execute '[^']+' on 'RTCPeerConnection':\s*/i, '')
              .slice(0, 72);
            this.diagnostics.lastError = `sig:${compact}`;
            this.emit();
          });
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
    if (this.configPromise) {
      await this.configPromise;
      return;
    }
    this.configPromise = (async () => {
      try {
        const remoteCfg = await this.transport?.fetchConfig();
        if (remoteCfg && Array.isArray(remoteCfg.iceServers) && remoteCfg.iceServers.length > 0) {
          const hasClientTurn = hasTurnEntry(this.iceServers);
          const hasServerTurn = remoteCfg.hasTurn || hasTurnEntry(remoteCfg.iceServers);
          if (hasServerTurn || !hasClientTurn) {
            this.iceServers = remoteCfg.iceServers;
            this.diagnostics.hasTurnConfigured = hasServerTurn;
            this.emit();
          }
          if (hasServerTurn) {
            this.configLoaded = true;
          }
        }
      } finally {
        this.configPromise = null;
      }
    })();
    await this.configPromise;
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
      // Re-kick shared AudioContext AND remote <audio> after getUserMedia in case iOS PlayAndRecord switch paused them
      this.ensureSharedAudioContext();
      this.ensureRemotePlayback();
      this.lastLocalSpeechAt = Date.now();
      this.applyMicTrackState();

      this.ensureTransport();
      await this.ensureIceConfig();

      // Pre-negotiated sendrecv transceiver lets replaceTrack(micTrack) go live in 0ms!
      // Only send an offer/mic_up if transceiver was somehow not already sendrecv.
      const micTrack = this.localStream.getAudioTracks()[0];
      if (micTrack && !this.micSuspendedForCapture) {
        this.bindLocalTrackEndGuard(micTrack);
        for (const [peerId, pc] of this.peers.entries()) {
          const audioTx = this.findPrimaryAudioTransceiver(pc);
          const alreadySendRecv = audioTx?.currentDirection === 'sendrecv';
          await this.attachLocalTrackToPeer(peerId, pc, micTrack);
          if (audioTx && !alreadySendRecv) {
            if (!this.isPolitePeer(peerId)) {
              await this.sendOffer(peerId, pc);
            } else {
              await this.transport?.send(peerId, 'ready', { ts: Date.now(), reason: 'mic_up' });
            }
          }
        }
      }

      if (
        this.lastKnownPeers.length === 0 ||
        Object.values(this.remoteSnapshots).some((p) => p.connected) ||
        Array.from(this.peers.values()).some(
          (pc) => pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed'
        )
      ) {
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
    this.retryAttempts = 0;
    this.configLoaded = false;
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

  /**
   * Always picks the SDP-associated audio transceiver (mid !== null) so we never attach
   * the local microphone to a dead unassociated Unified-Plan transceiver.
   */
  private findPrimaryAudioTransceiver(pc: RTCPeerConnection): RTCRtpTransceiver | undefined {
    const transceivers = pc.getTransceivers();
    const isAudio = (t: RTCRtpTransceiver) =>
      t.receiver?.track?.kind === 'audio' || t.sender?.track?.kind === 'audio';
    return (
      transceivers.find((t) => t.mid !== null && isAudio(t)) ||
      transceivers.find((t) => isAudio(t))
    );
  }

  private async attachLocalTrackToPeer(
    peerId: string,
    pc: RTCPeerConnection,
    micTrack: MediaStreamTrack
  ): Promise<void> {
    const audioTransceiver = this.findPrimaryAudioTransceiver(pc);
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
    // CRITICAL (Rev 45): Answerer (polite) MUST NOT call addTrack() before remote offer arrives,
    // otherwise Chromium Unified Plan spawns a second recvonly transceiver and orphans the mic!
    if (this.isPolitePeer(peerId)) {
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
        // Deterministic numeric comparison avoids string sort quirks (e.g. '8' > '10')
        const myNum = Number(this.currentUserId);
        const theirNum = Number(targetId);
        const isOfferer =
          Number.isFinite(myNum) && Number.isFinite(theirNum)
            ? myNum < theirNum
            : this.currentUserId < targetId;
        const pc = this.createPeerConnection(targetId, isOfferer ? 'offerer' : 'answerer');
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
    this.micAutoPaused = false;
    this.voiceIdlePaused = false;
    this.lastVoiceActivityAt = Date.now();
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
      el.muted = this.useWebAudioSpeaker ? true : this.speakerMuted;
      if (!this.useWebAudioSpeaker && !this.speakerMuted && el.paused) {
        el.play().catch(() => { });
      }
    }
    for (const out of this.remoteWebAudioOutputs.values()) {
      out.gain.gain.value = this.speakerMuted ? 0 : 1;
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
    if (this.disposed || this.micSuspendedForCapture || !this.transport || this.transport.mode === 'local') return;
    if (this.makingOffer.get(peerUserId) || pc.signalingState !== 'stable') {
      this.pendingRenegotiate.add(peerUserId);
      return;
    }
    this.pendingRenegotiate.delete(peerUserId);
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
    } catch (err) {
      this.diagnostics.lastError = `offer:${err instanceof Error ? err.message.slice(0, 48) : 'err'}`;
      this.emit();
    } finally {
      this.makingOffer.set(peerUserId, false);
    }
  }

  private createPeerConnection(
    peerUserId: string,
    role: 'offerer' | 'answerer'
  ): RTCPeerConnection {
    const pc = new RTCPeerConnection({
      iceServers: this.iceServers,
      iceCandidatePoolSize: 1,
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

    // CRITICAL (Rev 45 — Strict Unified-Plan Single Transceiver):
    // ONLY the Offerer pre-creates an audio transceiver (mid=0, sendrecv).
    // The Answerer MUST leave transceivers empty until setRemoteDescription(offer) matches mid=0;
    // otherwise Chromium leaves transceiver[0] unassociated (mid=null, tx:0KB) and answers recvonly!
    if (role === 'offerer') {
      const micTrack = this.localStream?.getAudioTracks()[0];
      if (micTrack && this.localStream) {
        const sender = pc.addTrack(micTrack, this.localStream);
        this.audioSenders.set(peerUserId, sender);
      } else {
        const transceiver = pc.addTransceiver('audio', { direction: 'sendrecv' });
        this.audioSenders.set(peerUserId, transceiver.sender);
      }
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

    pc.onsignalingstatechange = () => {
      if (
        pc.signalingState === 'stable' &&
        this.pendingRenegotiate.has(peerUserId) &&
        !this.isPolitePeer(peerUserId) &&
        !this.micSuspendedForCapture
      ) {
        this.pendingRenegotiate.delete(peerUserId);
        this.sendOffer(peerUserId, pc).catch(() => { });
      }
    };

    pc.onnegotiationneeded = () => {
      if (this.disposed || this.micSuspendedForCapture || this.isPolitePeer(peerUserId)) return;
      if (this.makingOffer.get(peerUserId) || pc.signalingState !== 'stable') return;
      this.sendOffer(peerUserId, pc).catch(() => { });
    };

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        if (ev.candidate.type === 'relay') {
          this.diagnostics.hasRelayCandidate = true;
        }
        const candJson = ev.candidate.toJSON() as Record<string, unknown>;
        const cached = this.localIceCache.get(peerUserId) || [];
        cached.push(ev.candidate.toJSON());
        this.localIceCache.set(peerUserId, cached.slice(-24));
        this.transport
          ?.send(peerUserId, 'ice', candJson)
          .then((ok) => {
            if (ok) {
              this.diagnostics.candidatesSent += 1;
            }
          })
          .catch(() => { });
      }
    };

    pc.oniceconnectionstatechange = () => {
      const iceState = pc.iceConnectionState;
      this.diagnostics.iceState = iceState;
      const prev = this.remoteSnapshots[peerUserId] || {
        userId: peerUserId,
        energy: 0,
        isSpeaking: false,
        connected: false,
      };
      if (iceState === 'failed') {
        this.remoteSnapshots[peerUserId] = { ...prev, connected: false };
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
          this.sendOffer(peerUserId, pc).catch(() => { });
        }
      } else if (iceState === 'closed') {
        this.clearDisconnectedTimer(peerUserId);
        this.remoteSnapshots[peerUserId] = { ...prev, connected: false };
      } else if (iceState === 'disconnected' && pc.connectionState !== 'connected') {
        this.remoteSnapshots[peerUserId] = { ...prev, connected: false };
        this.connectionState = 'reconnecting';
        // Fast recovery on brief mobile drop (3.5s) instead of waiting 15-30s for 'failed'
        this.clearDisconnectedTimer(peerUserId);
        const timerId = window.setTimeout(() => {
          this.disconnectedTimers.delete(peerUserId);
          if (this.disposed || this.micSuspendedForCapture) return;
          const livePc = this.peers.get(peerUserId);
          if (!livePc || livePc.iceConnectionState !== 'disconnected') return;
          try {
            livePc.restartIce?.();
          } catch {
            // ignore
          }
          if (!this.isPolitePeer(peerUserId)) {
            this.sendOffer(peerUserId, livePc).catch(() => { });
          } else {
            this.transport?.send(peerUserId, 'ready', { ts: Date.now(), reason: 'ice_recover' }).catch(() => { });
          }
        }, 3500);
        this.disconnectedTimers.set(peerUserId, timerId);
      } else if (iceState === 'connected' || iceState === 'completed') {
        // iOS WebKit often lags pc.connectionState behind iceConnectionState; treat ICE up as connected!
        this.clearDisconnectedTimer(peerUserId);
        this.retryAttempts = 0;
        this.localIceCache.delete(peerUserId);
        this.lastOfferResendAt.delete(peerUserId);
        this.offerRecoveryAttempted.delete(peerUserId);
        this.diagnostics.lastError = null;
        this.remoteSnapshots[peerUserId] = { ...prev, connected: true };
        this.connectionState = 'connected';
        this.errorHint = null;
      }
      this.updatePollingSpeed();
      this.ensureRafState();
      this.emit();
    };

    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      this.diagnostics.pcState = state;
      const isIceUp =
        pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed';
      const prev = this.remoteSnapshots[peerUserId] || {
        userId: peerUserId,
        energy: 0,
        isSpeaking: false,
        connected: false,
      };
      this.remoteSnapshots[peerUserId] = {
        ...prev,
        connected: state === 'connected' || isIceUp,
      };
      if (state === 'failed' || (state === 'disconnected' && !isIceUp)) {
        this.connectionState = 'reconnecting';
      } else if (state === 'connected' || isIceUp) {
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
      if (audioEl.srcObject !== stream) {
        audioEl.srcObject = stream;
      }
      this.remoteStreams.set(peerUserId, stream);
      if (this.useWebAudioSpeaker) {
        this.applySpeakerOutputRoute(peerUserId, stream);
      } else {
        audioEl.muted = this.speakerMuted;
      }
      const tryPlay = () => {
        if (this.speakerMuted || this.disposed) return;
        if (this.useWebAudioSpeaker) {
          this.ensureRemotePlayback();
          return;
        }
        if (!audioEl) return;
        audioEl.play().catch((err) => {
          this.diagnostics.lastError = `play:${err instanceof Error ? err.name.slice(0, 24) : 'blk'}`;
        });
      };
      tryPlay();
      // Ensure speaker wakes immediately if remote track toggles back from mute/replaceTrack
      ev.track.onunmute = () => tryPlay();
      // Note (Rev 41): Intentionally skip ctx.createMediaStreamSource(remoteStream) —
      // prevents iOS 17/18 WKWebView speaker hijack/muting AND removes an entire 48kHz DSP graph!
      // Remote speaking glow is driven cleanly by DataChannel {t:'vl'} + getStats inbound-rtp.audioLevel.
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
      await pc.addIceCandidate(candidate).catch(() => { });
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
    const fromId = String(pkt.senderUserId);
    if (pkt.signalType === 'leave') {
      this.closePeer(fromId);
      this.updatePollingSpeed();
      this.emit();
      return;
    }

    const polite = this.isPolitePeer(fromId);
    const pc =
      this.peers.get(fromId) ||
      this.createPeerConnection(fromId, polite ? 'answerer' : 'offerer');

    if (pkt.signalType === 'ready') {
      // CRITICAL (Rev 41.1): STRICT SINGLE-OFFERER RULE!
      // Polite peer NEVER sends offers (prevents m-line mismatch: 1 audio line vs 2 audio+DataChannel lines!).
      if (polite) {
        return;
      }
      // Cooldown-gated resend of cached offer + ICE (prevents o:7/1 c:0/36 signaling storms!)
      if (pc.signalingState === 'have-local-offer' && pc.localDescription?.sdp) {
        const now = Date.now();
        const lastSent = this.lastOfferResendAt.get(fromId) || 0;
        if (now - lastSent < 3000) return;
        this.lastOfferResendAt.set(fromId, now);
        const sdp = pc.localDescription.sdp;
        await this.transport?.send(fromId, 'offer', { type: 'offer', sdp });
        this.diagnostics.offersSent += 1;
        const cachedIce = this.localIceCache.get(fromId) || [];
        for (const c of cachedIce) {
          await this.transport?.send(fromId, 'ice', c as Record<string, unknown>);
        }
        this.emit();
        return;
      }
      const isMicUp = Boolean(pkt.data && pkt.data.reason === 'mic_up');
      if (pc.connectionState !== 'connected' || isMicUp) {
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

      let activePc = pc;
      if (offerCollision && polite) {
        await activePc.setLocalDescription({ type: 'rollback' }).catch(() => { });
      }
      try {
        await activePc.setRemoteDescription({ type: 'offer', sdp: pkt.data.sdp });
      } catch (err) {
        // One-shot clean PC reset on stale/mismatched SDP m-lines so polite peer NEVER gets stuck!
        if (polite && !this.offerRecoveryAttempted.has(fromId)) {
          this.offerRecoveryAttempted.add(fromId);
          this.closePeer(fromId);
          activePc = this.createPeerConnection(fromId, 'answerer');
          await activePc.setRemoteDescription({ type: 'offer', sdp: pkt.data.sdp });
        } else {
          throw err;
        }
      }
      await this.flushPendingIce(fromId, activePc);

      // CRITICAL (Rev 45): Unified Plan defaults answerer transceiver to 'recvonly'.
      // Force the ONE associated mid=0 transceiver to 'sendrecv' BEFORE createAnswer() so the
      // remote offerer never gets stuck at 'sendonly', and attach live micTrack via replaceTrack!
      const answerTx = this.findPrimaryAudioTransceiver(activePc);
      if (answerTx) {
        answerTx.direction = 'sendrecv';
        this.audioSenders.set(fromId, answerTx.sender);
        const micTrack = this.localStream?.getAudioTracks()[0];
        if (micTrack) {
          await answerTx.sender.replaceTrack(micTrack).catch(() => {});
        }
      }

      const answer = await activePc.createAnswer();
      const tunedSdp = tuneOpusSdp(answer.sdp || '', OPUS_TARGET_BITRATE_BPS);
      await activePc.setLocalDescription({ type: 'answer', sdp: tunedSdp });
      await this.transport?.send(fromId, 'answer', { type: 'answer', sdp: tunedSdp });
      this.diagnostics.lastError = null;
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
        await pc.addIceCandidate(candidateInit).catch(() => { });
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
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.2;
      source.connect(analyser);
      this.localSource = source;
      this.localAnalyser = analyser;
      // Full fftSize (512 samples ~10.6ms @ 48kHz) captures complete low-pitch vocal cycles
      this.localData = new Uint8Array(new ArrayBuffer(analyser.fftSize));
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
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.2;
      source.connect(analyser);
      this.remoteAnalysers.set(peerUserId, {
        source,
        analyser,
        data: new Uint8Array(new ArrayBuffer(analyser.fftSize)),
      });
    } catch {
      // ignore
    }
  }

  private computeRms(analyser: AnalyserNode, buf: Uint8Array<ArrayBuffer>): number {
    try {
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i += 1) {
        const norm = (buf[i] - 128) / 128;
        sum += norm * norm;
      }
      return Math.sqrt(sum / buf.length);
    } catch {
      return 0;
    }
  }

  private startRetryLoop(): void {
    if (this.retryTimer !== null) return;
    const scheduleNextRetry = () => {
      if (this.disposed) return;
      const delayMs = Math.min(32_000, 8_000 * Math.pow(2, Math.min(this.retryAttempts, 2)));
      this.retryTimer = window.setTimeout(() => {
        this.retryTimer = null;
        if (this.disposed) return;
        if (
          this.micSuspendedForCapture ||
          !this.transport ||
          this.transport.mode === 'local' ||
          (typeof document !== 'undefined' && document.visibilityState !== 'visible')
        ) {
          scheduleNextRetry();
          return;
        }
        let attempted = false;
        for (const peerId of this.lastKnownPeers) {
          const pc = this.peers.get(peerId);
          if (!pc) continue;
          if (
            pc.iceConnectionState === 'checking' ||
            pc.iceConnectionState === 'connected' ||
            pc.iceConnectionState === 'completed' ||
            pc.connectionState === 'connected' ||
            pc.connectionState === 'connecting'
          ) {
            continue;
          }
          // Cap automatic retries at 4 so broken NATs don't heat up the modem forever
          if (this.retryAttempts >= 4) continue;
          attempted = true;
          if (this.isPolitePeer(peerId)) {
            this.transport.send(peerId, 'ready', { ts: Date.now() }).catch(() => { });
          } else {
            this.sendOffer(peerId, pc).catch(() => { });
          }
        }
        if (attempted) this.retryAttempts += 1;
        scheduleNextRetry();
      }, delayMs);
    };
    scheduleNextRetry();
  }

  private startStatsLoop(): void {
    this.stopStatsLoop();
    const scheduleStats = () => {
      if (this.disposed) return;
      const intervalMs = this.isDataChannelOpen()
        ? 4500
        : this.peers.size > 0
          ? 1200
          : 5000;
      this.statsTimer = window.setTimeout(runStats, intervalMs);
    };
    const runStats = async () => {
      this.statsTimer = null;
      if (this.disposed) return;
      if (
        this.micSuspendedForCapture ||
        this.peers.size === 0 ||
        (typeof document !== 'undefined' && document.visibilityState !== 'visible')
      ) {
        scheduleStats();
        return;
      }
      const now = Date.now();
      for (const [peerId, pc] of this.peers.entries()) {
        try {
          const stats = await pc.getStats();
          let nextRtt: number | null = this.rttMs;
          let nextJitter = this.jitterMs;
          let relayActive = this.diagnostics.hasRelayCandidate;
          let inboundAudioLevel = -1;
          let localMediaSourceLevel = -1;
          let nextTxBytes = this.diagnostics.txBytes || 0;
          let nextRxBytes = this.diagnostics.rxBytes || 0;
          stats.forEach((report) => {
            if (report.type === 'candidate-pair' && report.state === 'succeeded') {
              if (typeof report.currentRoundTripTime === 'number') {
                nextRtt = Math.round(report.currentRoundTripTime * 1000);
              }
            }
            if (report.type === 'local-candidate' && report.candidateType === 'relay') {
              relayActive = true;
            }
            if (report.type === 'outbound-rtp' && report.kind === 'audio') {
              if (typeof report.bytesSent === 'number') {
                nextTxBytes = report.bytesSent;
              }
            }
            if (report.type === 'inbound-rtp' && report.kind === 'audio') {
              if (typeof report.bytesReceived === 'number') {
                nextRxBytes = report.bytesReceived;
              }
              if (typeof report.jitter === 'number') {
                nextJitter = updateRfc3550Jitter(nextJitter, report.jitter * 1000);
              }
              if (typeof report.audioLevel === 'number') {
                inboundAudioLevel = Math.max(0, Math.min(1, report.audioLevel));
              }
            }
            if (report.type === 'media-source' && report.kind === 'audio') {
              if (typeof report.audioLevel === 'number') {
                localMediaSourceLevel = Math.max(0, Math.min(1, report.audioLevel));
              }
            }
          });
          // Self-heal silently detached local mic sender (fixes 1-way silence after unmute/record!)
          const liveLocalTrack = this.localStream?.getAudioTracks()[0];
          const allTx = pc.getTransceivers();
          const nextTxCount = allTx.length;
          const audioTx = this.findPrimaryAudioTransceiver(pc);
          const nextTxDir = audioTx?.currentDirection || (audioTx ? `p:${audioTx.direction}` : 'none');
          if (liveLocalTrack && !this.isEffectivelyMuted() && !this.micSuspendedForCapture) {
            const sender = audioTx?.sender || this.audioSenders.get(peerId);
            if (sender && sender.track !== liveLocalTrack) {
              this.attachLocalTrackToPeer(peerId, pc, liveLocalTrack).catch(() => {});
            }
          }
          // Check if remote <audio> element is stuck paused while speaker is unmuted
          const remoteEl = this.remoteAudioEls.get(peerId);
          const nextAudioPaused = Boolean(
            !this.useWebAudioSpeaker &&
            remoteEl &&
            !this.speakerMuted &&
            remoteEl.paused &&
            remoteEl.srcObject
          );
          if (nextAudioPaused && remoteEl) {
            remoteEl.muted = false;
            remoteEl.volume = 1;
            remoteEl.play().catch(() => { });
          }
          let shouldWakeMeter = false;
          if (inboundAudioLevel >= 0) {
            const normIn = normalizeDbLoudness(inboundAudioLevel);
            this.statsPeerLevels.set(peerId, { level: normIn, at: now });
            if (normIn > 0.015) shouldWakeMeter = true;
          }
          if (localMediaSourceLevel >= 0) {
            const normLoc = normalizeDbLoudness(localMediaSourceLevel);
            this.localStatsLevel = { level: normLoc, at: now };
            if (normLoc > 0.015) shouldWakeMeter = true;
          }
          if (shouldWakeMeter || this.meterTimer === null) {
            this.ensureRafState();
          }
          if (
            nextRtt !== this.rttMs ||
            nextJitter !== this.jitterMs ||
            relayActive !== this.diagnostics.hasRelayCandidate ||
            nextAudioPaused !== Boolean(this.diagnostics.audioPaused) ||
            nextTxBytes !== this.diagnostics.txBytes ||
            nextRxBytes !== this.diagnostics.rxBytes ||
            nextTxDir !== this.diagnostics.txDir ||
            nextTxCount !== this.diagnostics.txCount
          ) {
            this.rttMs = nextRtt;
            this.jitterMs = nextJitter;
            this.diagnostics.hasRelayCandidate = relayActive;
            this.diagnostics.audioPaused = nextAudioPaused;
            this.diagnostics.txBytes = nextTxBytes;
            this.diagnostics.rxBytes = nextRxBytes;
            this.diagnostics.txDir = nextTxDir;
            this.diagnostics.txCount = nextTxCount;
            this.emit();
          }
        } catch {
          // ignore stats error
        }
      }
      // Smart 15-min Idle Voice Sleep (keeps room & WebRTC alive, pauses open mic & AudioContext to save battery)
      const idleNow = Date.now();
      if (
        this.mode === 'open' &&
        !this.voiceIdlePaused &&
        this.remoteLevel < 0.02 &&
        idleNow - this.lastVoiceActivityAt >= 15 * 60 * 1000
      ) {
        this.mode = 'muted';
        this.voiceIdlePaused = true;
        this.applyMicTrackState();
        if (this.sharedCtx && (this.sharedCtx.state as string) === 'running') {
          this.sharedCtx.suspend().catch(() => { });
        }
        this.emit();
      }
      scheduleStats();
    };
    scheduleStats();
  }

  private stopStatsLoop(): void {
    if (this.statsTimer !== null) {
      window.clearTimeout(this.statsTimer);
      this.statsTimer = null;
    }
  }

  private clearDisconnectedTimer(peerUserId: string): void {
    const id = this.disconnectedTimers.get(peerUserId);
    if (id !== undefined) {
      window.clearTimeout(id);
      this.disconnectedTimers.delete(peerUserId);
    }
  }

  private bindLocalTrackEndGuard(track: MediaStreamTrack): void {
    track.onended = () => {
      if (this.disposed || this.micSuspendedForCapture) return;
      if (this.localStream?.getAudioTracks()[0] === track) {
        this.localStream = null;
        this.mode = 'muted';
        this.micAutoPaused = true;
        this.localLevel = 0;
        this.localSpeaking = false;
        this.errorHint = 'Mic interrupted — tap to resume.';
        this.emit();
      }
    };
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
    this.localIceCache.delete(peerUserId);
    this.lastOfferResendAt.delete(peerUserId);
    this.clearDisconnectedTimer(peerUserId);
    this.makingOffer.delete(peerUserId);
    this.ignoreOffer.delete(peerUserId);
    const audioEl = this.remoteAudioEls.get(peerUserId);
    if (audioEl) {
      audioEl.srcObject = null;
      audioEl.remove();
      this.remoteAudioEls.delete(peerUserId);
    }
    this.remoteStreams.delete(peerUserId);
    const webOut = this.remoteWebAudioOutputs.get(peerUserId);
    if (webOut) {
      try {
        webOut.source.disconnect();
        webOut.gain.disconnect();
      } catch {
        // ignore
      }
      this.remoteWebAudioOutputs.delete(peerUserId);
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
    this.dcPeerLevels.delete(peerUserId);
    this.statsPeerLevels.delete(peerUserId);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopStatsLoop();
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.clearMeterTimer();
    this.frameListeners.clear();
    this.dataListeners.clear();

    if (this.transport) {
      for (const peerId of this.peers.keys()) {
        this.transport.send(peerId, 'leave', {}).catch(() => { });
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
      this.sharedCtx.close().catch(() => { });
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
