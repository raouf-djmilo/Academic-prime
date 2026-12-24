// Isolated WebRTC P2P Opus Voice Engine (Revision 20B)
// - Mobile Opus SDP tuning (24 kbps, FEC, DTX silence suppression)
// - Perceptual dBFS loudness normalization ([-52 dB, -12 dB] -> [0, 1])
// - Asymmetric Attack/Release envelope (0.45 attack / 0.14 release)
// - Single shared requestAnimationFrame loop driving DOM/SVG refs at 120 FPS (ZERO React setState!)
// - Default public STUN + env-driven TURN (VITE_TURN_URL / VITE_TURN_CREDENTIAL)
// - Strict hardware teardown on exit/background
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

function buildIceServers(): VoiceIceServerConfig[] {
  const servers: VoiceIceServerConfig[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];
  const turnUrl = (import.meta.env.VITE_TURN_URL as string | undefined)?.trim();
  const turnUser = (import.meta.env.VITE_TURN_USERNAME as string | undefined)?.trim();
  const turnCred = (import.meta.env.VITE_TURN_CREDENTIAL as string | undefined)?.trim();
  if (turnUrl) {
    servers.push({
      urls: turnUrl.split(',').map((u) => u.trim()).filter(Boolean),
      username: turnUser || undefined,
      credential: turnCred || undefined,
    });
  }
  return servers;
}

export class WebRtcVoiceEngine {
  private readonly roomCode: string;
  private readonly currentUserId: string;
  private readonly onSnapshot: (snap: VoiceSessionSnapshot) => void;

  private transport: VoiceSignalTransport | null = null;
  private peers = new Map<string, RTCPeerConnection>();
  private remoteAudioEls = new Map<string, HTMLAudioElement>();
  private remoteSnapshots: Record<string, PeerVoiceSnapshot> = {};
  private remoteAnalysers = new Map<
    string,
    { ctx: AudioContext; analyser: AnalyserNode; data: Uint8Array<ArrayBuffer> }
  >();

  private localStream: MediaStream | null = null;
  private localCtx: AudioContext | null = null;
  private localAnalyser: AnalyserNode | null = null;
  private localData: Uint8Array<ArrayBuffer> | null = null;

  private connectionState: VoiceConnectionState = 'idle';
  private mode: VoiceMode = 'muted';
  private speakerMuted = false;
  private pttPressed = false;
  private listeningAutoMuted = false;

  // High-frequency live meter values (updated in rAF, never triggers React setState!)
  private localLevel = 0;
  private remoteLevel = 0;
  private peerLevels: Record<string, number> = {};
  private lastLocalSpeechAt = 0;
  private frameListeners = new Set<VoiceFrameListener>();

  // Discrete React snapshot values
  private localSpeaking = false;
  private rttMs: number | null = null;
  private jitterMs = 0;
  private errorHint: string | null = null;

  private rafId: number | null = null;
  private statsTimer: number | null = null;
  private disposed = false;

  constructor(params: {
    roomCode: string;
    currentUserId: string;
    onSnapshot: (snap: VoiceSessionSnapshot) => void;
  }) {
    this.roomCode = params.roomCode;
    this.currentUserId = params.currentUserId;
    this.onSnapshot = params.onSnapshot;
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
    // Push one initial frame immediately so refs settle accurately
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
    const anyRemoteSpeaking = Object.values(this.remoteSnapshots).some((p) => p.isSpeaking);
    return {
      connectionState: this.connectionState,
      mode: this.mode,
      speakerMuted: this.speakerMuted,
      pttPressed: this.pttPressed,
      localEnergy: this.localLevel,
      localSpeaking: this.localSpeaking,
      remotePeers: { ...this.remoteSnapshots },
      rttMs: this.rttMs,
      jitterMs: this.jitterMs,
      audioDuckGain: getDuckingGain(this.localSpeaking || anyRemoteSpeaking),
      errorHint: this.errorHint,
      signalingMode: this.transport?.mode || 'local',
    };
  }

  private emit(): void {
    if (this.disposed) return;
    this.onSnapshot(this.getSnapshot());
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
    if (this.connectionState !== 'connected') return false;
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

    let discreteDirty = false;
    const now = Date.now();

    // 1) Local Mic Perceptual dBFS + Attack/Release Envelope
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

    // 2) Remote Peers Perceptual dBFS + Attack/Release Envelope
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

    // Push directly to DOM/SVG refs (ZERO React setState!)
    this.notifyFrameListeners();

    // Emit React snapshot ONLY on discrete speaking edge flips
    if (discreteDirty) {
      this.emit();
    }

    if (this.shouldRunRaf()) {
      this.rafId = window.requestAnimationFrame(this.tickFrame);
    }
  };

  public async connect(peerUserIds: string[]): Promise<void> {
    if (this.disposed) return;
    if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.connectionState = 'unsupported';
      this.errorHint = 'Microphone unavailable in this browser.';
      this.emit();
      return;
    }

    if (this.connectionState === 'connected' || this.connectionState === 'connecting') {
      await this.syncPeers(peerUserIds);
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

      this.transport = createVoiceSignalTransport({
        roomCode: this.roomCode,
        currentUserId: this.currentUserId,
      });
      this.transport.start((pkt) => {
        this.handleIncomingSignal(pkt).catch(() => {});
      });

      this.connectionState = 'connected';
      this.startStatsLoop();
      this.ensureRafState();
      this.emit();

      await this.syncPeers(peerUserIds);
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        this.connectionState = 'permission_denied';
        this.errorHint = 'Allow microphone access in Telegram or browser settings to talk.';
      } else {
        this.connectionState = 'error';
        this.errorHint = 'Could not start voice chat. Tap mic to retry.';
      }
      this.emit();
    }
  }

  public async syncPeers(peerUserIds: string[]): Promise<void> {
    if (this.disposed || !this.localStream) return;
    const targets = Array.from(
      new Set(peerUserIds.filter((id) => id && id !== this.currentUserId))
    );
    for (const targetId of targets) {
      if (!this.peers.has(targetId)) {
        const isOfferer = this.currentUserId < targetId;
        const pc = this.createPeerConnection(targetId);
        if (isOfferer) {
          const offer = await pc.createOffer();
          const tunedSdp = tuneOpusSdp(offer.sdp || '', OPUS_TARGET_BITRATE_BPS);
          await pc.setLocalDescription({ type: 'offer', sdp: tunedSdp });
          await this.transport?.send(targetId, 'offer', {
            type: 'offer',
            sdp: tunedSdp,
          });
        }
      }
    }
  }

  public async setMode(nextMode: VoiceMode, peerUserIds: string[] = []): Promise<void> {
    this.mode = nextMode;
    this.pttPressed = false;
    if (nextMode !== 'muted' && this.connectionState !== 'connected') {
      await this.connect(peerUserIds);
    }
    if (this.localCtx && this.localCtx.state === 'suspended') {
      this.localCtx.resume().catch(() => {});
    }
    this.applyMicTrackState();
    this.emit();
  }

  public setPttPressed(pressed: boolean): void {
    this.pttPressed = pressed;
    if (pressed && this.localCtx && this.localCtx.state === 'suspended') {
      this.localCtx.resume().catch(() => {});
    }
    this.applyMicTrackState();
    this.emit();
  }

  public toggleSpeakerMuted(): void {
    this.speakerMuted = !this.speakerMuted;
    for (const el of this.remoteAudioEls.values()) {
      el.muted = this.speakerMuted;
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

  private createPeerConnection(peerUserId: string): RTCPeerConnection {
    const pc = new RTCPeerConnection({ iceServers: buildIceServers() });
    this.peers.set(peerUserId, pc);
    this.remoteSnapshots[peerUserId] = {
      userId: peerUserId,
      energy: 0,
      isSpeaking: false,
      connected: false,
    };
    this.peerLevels[peerUserId] = 0;

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        pc.addTrack(track, this.localStream);
      }
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.transport?.send(peerUserId, 'ice', ev.candidate.toJSON() as Record<string, unknown>);
      }
    };

    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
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
      }
      this.ensureRafState();
      this.emit();
    };

    pc.ontrack = (ev) => {
      const stream = ev.streams[0];
      if (!stream) return;
      let audioEl = this.remoteAudioEls.get(peerUserId);
      if (!audioEl) {
        audioEl = document.createElement('audio');
        audioEl.autoplay = true;
        audioEl.setAttribute('playsinline', 'true');
        this.remoteAudioEls.set(peerUserId, audioEl);
      }
      audioEl.srcObject = stream;
      audioEl.muted = this.speakerMuted;
      audioEl.play().catch(() => {});
      this.setupRemoteAnalyser(peerUserId, stream);
      this.ensureRafState();
    };

    return pc;
  }

  private async handleIncomingSignal(pkt: VoiceSignalPacket): Promise<void> {
    if (this.disposed) return;
    const fromId = pkt.senderUserId;
    if (pkt.signalType === 'leave') {
      this.closePeer(fromId);
      this.emit();
      return;
    }

    const pc = this.peers.get(fromId) || this.createPeerConnection(fromId);

    if (pkt.signalType === 'offer' && typeof pkt.data.sdp === 'string') {
      await pc.setRemoteDescription({ type: 'offer', sdp: pkt.data.sdp });
      const answer = await pc.createAnswer();
      const tunedSdp = tuneOpusSdp(answer.sdp || '', OPUS_TARGET_BITRATE_BPS);
      await pc.setLocalDescription({ type: 'answer', sdp: tunedSdp });
      await this.transport?.send(fromId, 'answer', { type: 'answer', sdp: tunedSdp });
    } else if (pkt.signalType === 'answer' && typeof pkt.data.sdp === 'string') {
      if (pc.signalingState !== 'stable') {
        await pc.setRemoteDescription({ type: 'answer', sdp: pkt.data.sdp });
      }
    } else if (pkt.signalType === 'ice' && pkt.data.candidate) {
      await pc.addIceCandidate(pkt.data as unknown as RTCIceCandidateInit).catch(() => {});
    }
  }

  private setupLocalAnalyser(stream: MediaStream): void {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.2;
      source.connect(analyser);
      this.localCtx = ctx;
      this.localAnalyser = analyser;
      this.localData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    } catch {
      // ignore if audio context blocked
    }
  }

  private setupRemoteAnalyser(peerUserId: string, stream: MediaStream): void {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const prev = this.remoteAnalysers.get(peerUserId);
      if (prev) prev.ctx.close().catch(() => {});
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.2;
      source.connect(analyser);
      this.remoteAnalysers.set(peerUserId, {
        ctx,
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

  private startStatsLoop(): void {
    this.stopStatsLoop();
    this.statsTimer = window.setInterval(async () => {
      const firstPc = this.peers.values().next().value as RTCPeerConnection | undefined;
      if (!firstPc) return;
      try {
        const stats = await firstPc.getStats();
        let nextRtt: number | null = this.rttMs;
        let nextJitter = this.jitterMs;
        stats.forEach((report) => {
          if (report.type === 'candidate-pair' && report.state === 'succeeded') {
            if (typeof report.currentRoundTripTime === 'number') {
              nextRtt = Math.round(report.currentRoundTripTime * 1000);
            }
          }
          if (report.type === 'inbound-rtp' && report.kind === 'audio') {
            if (typeof report.jitter === 'number') {
              nextJitter = updateRfc3550Jitter(nextJitter, report.jitter * 1000);
            }
          }
        });
        if (nextRtt !== this.rttMs || nextJitter !== this.jitterMs) {
          this.rttMs = nextRtt;
          this.jitterMs = nextJitter;
          this.emit();
        }
      } catch {
        // ignore stats error
      }
    }, 2000);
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
    const audioEl = this.remoteAudioEls.get(peerUserId);
    if (audioEl) {
      audioEl.srcObject = null;
      this.remoteAudioEls.delete(peerUserId);
    }
    const remoteAn = this.remoteAnalysers.get(peerUserId);
    if (remoteAn) {
      remoteAn.ctx.close().catch(() => {});
      this.remoteAnalysers.delete(peerUserId);
    }
    delete this.remoteSnapshots[peerUserId];
    delete this.peerLevels[peerUserId];
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopStatsLoop();
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.frameListeners.clear();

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

    if (this.localCtx) {
      this.localCtx.close().catch(() => {});
      this.localCtx = null;
    }

    this.localAnalyser = null;
    this.localData = null;
    this.connectionState = 'idle';
    this.localLevel = 0;
    this.remoteLevel = 0;
    this.localSpeaking = false;
  }
}
