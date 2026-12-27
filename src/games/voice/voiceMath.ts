// Pure, Testable Voice Audio & Network Math (Revision 20A)
// Zero DOM / WebRTC dependencies so it can be unit tested directly in Node.

export const VOICE_EWMA_PREV_WEIGHT = 0.75;
export const VOICE_EWMA_SAMPLE_WEIGHT = 0.25;
export const SPEAKING_ENERGY_THRESHOLD = 0.065;
export const OPUS_TARGET_BITRATE_BPS = 20_000;
export const SFX_DUCK_GAIN_ACTIVE = 0.25;
export const SFX_DUCK_GAIN_IDLE = 1.0;

/**
 * Exponentially Weighted Moving Average voice energy:
 * E_t = 0.75 * E_{t-1} + 0.25 * RMS_t (clamped to [0, 1])
 */
export function computeEwmaVoiceEnergy(prevEnergy: number, sampleRms: number): number {
  const prev = Math.max(0, Math.min(1, Number.isFinite(prevEnergy) ? prevEnergy : 0));
  const curr = Math.max(0, Math.min(1, Number.isFinite(sampleRms) ? sampleRms : 0));
  return VOICE_EWMA_PREV_WEIGHT * prev + VOICE_EWMA_SAMPLE_WEIGHT * curr;
}

/**
 * Hysteresis speaking detector to prevent avatar ring flickering.
 */
export function isVoiceSpeaking(energy: number, wasSpeaking: boolean): boolean {
  if (wasSpeaking) {
    return energy >= SPEAKING_ENERGY_THRESHOLD * 0.65;
  }
  return energy >= SPEAKING_ENERGY_THRESHOLD;
}

/**
 * RFC 3550 interarrival jitter estimator (milliseconds):
 * J(i) = J(i-1) + (|D| - J(i-1)) / 16
 */
export function updateRfc3550Jitter(prevJitterMs: number, transitDeltaMs: number): number {
  const prev = Math.max(0, Number.isFinite(prevJitterMs) ? prevJitterMs : 0);
  const absDiff = Math.max(0, Math.abs(Number.isFinite(transitDeltaMs) ? transitDeltaMs : 0));
  const next = prev + (absDiff - prev) / 16;
  return Math.min(500, Math.round(next * 100) / 100);
}

/**
 * Estimates mobile Opus bandwidth (kbps) with DTX silence suppression.
 */
export function estimateOpusBandwidthKbps(params: {
  bitrateBps?: number;
  dtxEnabled: boolean;
  speakingRatio: number; // 0..1
}): number {
  const baseBps = Math.max(6_000, Number(params.bitrateBps || OPUS_TARGET_BITRATE_BPS));
  const ratio = Math.max(0, Math.min(1, params.speakingRatio));
  const effectiveBps = params.dtxEnabled ? baseBps * ratio + 1_200 * (1 - ratio) : baseBps;
  return Math.round((effectiveBps / 1000) * 10) / 10;
}

/**
 * AudioArbiter ducking rule: lower game SFX when a player speaks so voices remain clear.
 */
export function getDuckingGain(anySpeaking: boolean): number {
  return anySpeaking ? SFX_DUCK_GAIN_ACTIVE : SFX_DUCK_GAIN_IDLE;
}

/**
 * IELTS Integrity guard: auto-mute live voice mic during active listening clips.
 */
export function shouldAutoMuteForListening(isListeningClipPlaying: boolean): boolean {
  return Boolean(isListeningClipPlaying);
}

/**
 * Tunes outgoing Opus SDP for maximum iOS WebKit <-> Chrome bidirectional stability (Rev 41):
 * - Native 20ms WebRTC framing (ZERO forced a=ptime:60 or maxplaybackrate mismatch that causes 1-way drops!)
 * - Mono 20 kbps target + in-band FEC + DTX=1 (~95% fewer silent packets, crisp wideband voice).
 */
export function tuneOpusSdp(sdp: string, bitrateBps = OPUS_TARGET_BITRATE_BPS): string {
  if (!sdp || !/opus\/48000/i.test(sdp)) return sdp;
  const match = sdp.match(/a=rtpmap:(\d+)\s+opus\/48000/i);
  if (!match) return sdp;
  const pt = match[1];
  const params = `minptime=10;stereo=0;sprop-stereo=0;useinbandfec=1;usedtx=1;maxaveragebitrate=${Math.max(
    12_000,
    Math.round(bitrateBps)
  )}`;
  const fmtpRe = new RegExp(`a=fmtp:${pt}\\s+([^\\r\\n]+)`, 'i');
  let out = sdp;
  if (fmtpRe.test(out)) {
    out = out.replace(fmtpRe, (_full, existing: string) => {
      const cleaned = existing
        .split(';')
        .map((s) => s.trim())
        .filter(
          (s) =>
            s &&
            !/^(useinbandfec|usedtx|maxaveragebitrate|minptime|ptime|stereo|sprop-stereo|maxplaybackrate)=/i.test(
              s
            )
        );
      return `a=fmtp:${pt} ${[...cleaned, params].join(';')}`;
    });
  } else {
    out = out.replace(
      new RegExp(`(a=rtpmap:${pt}\\s+opus\\/48000[^\\r\\n]*\\r?\\n)`, 'i'),
      `$1a=fmtp:${pt} ${params}\r\n`
    );
  }
  // Strip any stale forced a=ptime line so WebKit/Chrome negotiate native stable 20ms framing
  out = out.replace(/^a=ptime:\d+\r?\n/gim, '');
  return out;
}

export const VOICE_DB_FLOOR = -52;
export const VOICE_DB_CEIL = -12;
export const VOICE_ATTACK_ALPHA = 0.45;
export const VOICE_RELEASE_ALPHA = 0.14;

/**
 * Perceptual dBFS loudness mapping:
 * [-52 dBFS, -12 dBFS] -> [0, 1]
 */
export function normalizeDbLoudness(
  rms: number,
  minDb = VOICE_DB_FLOOR,
  maxDb = VOICE_DB_CEIL
): number {
  if (!Number.isFinite(rms) || rms <= 0.00001) return 0;
  const db = 20 * Math.log10(rms);
  if (db <= minDb) return 0;
  if (db >= maxDb) return 1;
  return (db - minDb) / (maxDb - minDb);
}

/**
 * Asymmetric Attack / Release envelope so speech onset snaps cleanly
 * and silence glides smoothly without jittery flickering.
 */
export function stepAttackRelease(
  prevLevel: number,
  targetLevel: number,
  attackAlpha = VOICE_ATTACK_ALPHA,
  releaseAlpha = VOICE_RELEASE_ALPHA
): number {
  const prev = Math.max(0, Math.min(1, Number.isFinite(prevLevel) ? prevLevel : 0));
  const target = Math.max(0, Math.min(1, Number.isFinite(targetLevel) ? targetLevel : 0));
  const alpha = target >= prev ? attackAlpha : releaseAlpha;
  const next = prev + alpha * (target - prev);
  return next < 0.004 ? 0 : Math.min(1, next);
}

export interface SpeakerArcVisualState {
  activeCount: 0 | 1 | 2 | 3;
  opacities: [number, number, number];
  scales: [number, number, number];
  offsets: [number, number, number];
}

/**
 * Maps remote loudness [0..1] to 3 progressive speaker wave arcs.
 * <0.10 -> 0 active (dim), >=0.10 -> 1, >=0.38 -> 2, >=0.68 -> 3.
 */
export function computeSpeakerArcStates(
  level: number,
  speakerMuted: boolean
): SpeakerArcVisualState {
  if (speakerMuted || !Number.isFinite(level) || level < 0.1) {
    return {
      activeCount: 0,
      opacities: [0.22, 0.22, 0.22],
      scales: [1, 1, 1],
      offsets: [0, 0, 0],
    };
  }
  const l = Math.max(0, Math.min(1, level));
  if (l < 0.38) {
    const t = (l - 0.1) / 0.28;
    return {
      activeCount: 1,
      opacities: [0.72 + t * 0.28, 0.22, 0.22],
      scales: [1 + t * 0.08, 1, 1],
      offsets: [t * 0.4, 0, 0],
    };
  }
  if (l < 0.68) {
    const t = (l - 0.38) / 0.3;
    return {
      activeCount: 2,
      opacities: [1, 0.68 + t * 0.32, 0.22],
      scales: [1.08, 1 + t * 0.1, 1],
      offsets: [0.45, 0.4 + t * 0.6, 0],
    };
  }
  const t = (l - 0.68) / 0.32;
  return {
    activeCount: 3,
    opacities: [1, 1, 0.72 + t * 0.28],
    scales: [1.08 + t * 0.04, 1.1 + t * 0.05, 1 + t * 0.12],
    offsets: [0.5 + t * 0.3, 1.0 + t * 0.4, 0.7 + t * 0.85],
  };
}

export interface DiagnosticBadgeInput {
  connectionState: string;
  signalingMode: 'go_ws' | 'edge_ws' | 'tgcloud_relay' | 'local';
  peerCount: number;
  peerConnectedCount: number;
  iceState: string;
  signalOk: boolean;
  signalError: string | null;
  hasTurnConfigured: boolean;
}

export interface DiagnosticBadgeOutput {
  visible: boolean;
  tone: 'info' | 'warning' | 'error';
  label: string;
  detail: string;
  canRetry: boolean;
}

/**
 * Shows a compact diagnostic badge ONLY while linking or failing;
 * hides cleanly once peers are linked (or when alone in a room).
 */
export function resolveVoiceDiagnosticBadge(input: DiagnosticBadgeInput): DiagnosticBadgeOutput {
  if (input.connectionState === 'permission_denied') {
    return {
      visible: true,
      tone: 'error',
      label: 'Mic blocked',
      detail: 'Allow microphone access in Telegram or browser settings.',
      canRetry: true,
    };
  }
  if (input.connectionState === 'unsupported') {
    return {
      visible: true,
      tone: 'error',
      label: 'No mic API',
      detail: 'Open inside Telegram on mobile or HTTPS browser.',
      canRetry: false,
    };
  }
  if (input.peerCount === 0) {
    return { visible: false, tone: 'info', label: '', detail: '', canRetry: false };
  }
  if (input.peerConnectedCount >= 1 && input.iceState !== 'failed') {
    return { visible: false, tone: 'info', label: '', detail: '', canRetry: false };
  }
  if (input.signalingMode === 'local') {
    return {
      visible: true,
      tone: 'warning',
      label: 'Preview mode',
      detail: 'Open both players inside Telegram for live voice.',
      canRetry: false,
    };
  }
  if (!input.signalOk && input.signalError) {
    return {
      visible: true,
      tone: 'error',
      label: 'Signal offline',
      detail: input.signalError,
      canRetry: true,
    };
  }
  if (input.iceState === 'failed' || input.iceState === 'disconnected') {
    return {
      visible: true,
      tone: 'warning',
      label: input.hasTurnConfigured ? 'Audio retry' : 'Relay needed',
      detail: input.hasTurnConfigured
        ? 'Network interrupted. Tap Retry to reconnect audio.'
        : '4G/5G NAT blocked direct P2P. Add TURN server for reliable calls.',
      canRetry: true,
    };
  }
  if (input.connectionState === 'error') {
    return {
      visible: true,
      tone: 'error',
      label: 'Audio error',
      detail: 'Could not link peer audio. Tap Retry.',
      canRetry: true,
    };
  }
  if (input.connectionState === 'connecting' || input.connectionState === 'reconnecting') {
    return {
      visible: true,
      tone: 'info',
      label: 'Linking audio...',
      detail: input.hasTurnConfigured ? 'Connecting via STUN/TURN...' : 'Connecting peer-to-peer...',
      canRetry: false,
    };
  }
  return { visible: false, tone: 'info', label: '', detail: '', canRetry: false };
}


