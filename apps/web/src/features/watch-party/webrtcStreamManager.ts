import type {
  StreamQuality,
  StreamSignalPayload,
  WsClientEvent,
} from '@doomsday/shared';

export type StreamViewerConnectionState = 'idle' | 'connecting' | 'connected' | 'failed';

export interface StreamLiveStats {
  width: number;
  height: number;
  fps: number;
  bitrateKbps: number;
  codec: string | null;
  rttMs?: number;
  packetsLost?: number;
  health?: 'good' | 'fair' | 'poor';
  limitationReason?: 'none' | 'cpu' | 'bandwidth' | 'other';
}

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

interface QualityPreset {
  width: number;
  height: number;
  frameRate: number;
  maxBitrate: number;
  startBitrateKbps: number;
  minBitrateKbps: number;
  maxBitrateKbps: number;
}

const QUALITY_PRESETS: Record<StreamQuality, QualityPreset> = {
  '720p30': {
    width: 1280,
    height: 720,
    frameRate: 30,
    maxBitrate: 3_500_000,
    startBitrateKbps: 2_000,
    minBitrateKbps: 1_200,
    maxBitrateKbps: 3_500,
  },
  '1080p30': {
    width: 1920,
    height: 1080,
    frameRate: 30,
    maxBitrate: 6_500_000,
    startBitrateKbps: 3_500,
    minBitrateKbps: 2_000,
    maxBitrateKbps: 6_500,
  },
  '1080p60': {
    width: 1920,
    height: 1080,
    frameRate: 60,
    maxBitrate: 9_000_000,
    startBitrateKbps: 4_500,
    minBitrateKbps: 2_500,
    maxBitrateKbps: 9_000,
  },
};

export function computeEffectiveBitrateBps(preset: QualityPreset, viewerCount: number): number {
  if (viewerCount <= 2) return preset.maxBitrate;
  if (viewerCount === 3) return Math.max(2_500_000, Math.round(preset.maxBitrate * 0.85));
  if (viewerCount === 4) return Math.max(2_200_000, Math.round(preset.maxBitrate * 0.7));
  return Math.max(2_000_000, Math.round(preset.maxBitrate * 0.55));
}

function mergeFmtpLine(
  existingLine: string,
  stripPrefixes: string[],
  appendParams: string[]
): string {
  const spaceIdx = existingLine.indexOf(' ');
  const prefix = spaceIdx === -1 ? existingLine : existingLine.slice(0, spaceIdx);
  const rawParams = spaceIdx === -1 ? '' : existingLine.slice(spaceIdx + 1).trim();
  const kept = rawParams
    .split(';')
    .map((p) => p.trim())
    .filter(Boolean)
    .filter((param) => !stripPrefixes.some((p) => param.startsWith(p)));
  return `${prefix} ${[...kept, ...appendParams].join(';')}`;
}

export function tuneSdpForQuality(
  sdp: string,
  quality: StreamQuality,
  viewerCount = 1
): string {
  if (!sdp || !sdp.includes('m=')) return sdp;
  const eol = sdp.includes('\r\n') ? '\r\n' : '\n';
  const preset = QUALITY_PRESETS[quality] ?? QUALITY_PRESETS['1080p30'];
  const maxBps = computeEffectiveBitrateBps(preset, Math.max(1, viewerCount));
  const maxKbps = Math.max(500, Math.round(maxBps / 1000));
  const startKbps = Math.min(preset.startBitrateKbps, maxKbps);
  const minKbps = Math.min(preset.minBitrateKbps, startKbps);

  const rawLines = sdp.split(/\r?\n/);
  const blocks: string[][] = [[]];
  for (const line of rawLines) {
    if (line.startsWith('m=')) {
      blocks.push([line]);
    } else {
      blocks[blocks.length - 1]!.push(line);
    }
  }

  const videoBitrateParams = [
    `x-google-start-bitrate=${startKbps}`,
    `x-google-min-bitrate=${minKbps}`,
    `x-google-max-bitrate=${maxKbps}`,
  ];
  const videoStripPrefixes = [
    'x-google-start-bitrate=',
    'x-google-min-bitrate=',
    'x-google-max-bitrate=',
  ];
  const audioStereoParams = [
    'stereo=1',
    'sprop-stereo=1',
    'maxaveragebitrate=128000',
    'usedtx=0',
  ];
  const audioStripPrefixes = ['stereo=', 'sprop-stereo=', 'maxaveragebitrate=', 'usedtx='];

  const tunedBlocks = blocks.map((block) => {
    const header = block[0] ?? '';
    if (header.startsWith('m=video')) {
      const videoPts = new Set<string>();
      for (const line of block) {
        const match = /^a=rtpmap:(\d+)\s+(H264|VP9|AV1|VP8)\b/i.exec(line);
        if (match?.[1]) {
          videoPts.add(match[1]);
        }
      }
      const existingFmtpPts = new Set<string>();
      for (const line of block) {
        const match = /^a=fmtp:(\d+)\b/.exec(line);
        if (match?.[1]) {
          existingFmtpPts.add(match[1]);
        }
      }

      const filtered = block.filter((line) => !/^b=AS:/i.test(line));
      const hasCLine = filtered.some((line) => line.startsWith('c='));
      let insertedBLine = false;
      const out: string[] = [];

      for (const line of filtered) {
        const fmtpMatch = /^a=fmtp:(\d+)\b/.exec(line);
        if (fmtpMatch?.[1] && videoPts.has(fmtpMatch[1])) {
          out.push(mergeFmtpLine(line, videoStripPrefixes, videoBitrateParams));
          continue;
        }
        out.push(line);

        if (!insertedBLine && ((hasCLine && line.startsWith('c=')) || (!hasCLine && line.startsWith('m=video')))) {
          out.push(`b=AS:${maxKbps}`);
          insertedBLine = true;
        }

        const rtpmapMatch = /^a=rtpmap:(\d+)\s+(H264|VP9|AV1|VP8)\b/i.exec(line);
        if (rtpmapMatch?.[1] && !existingFmtpPts.has(rtpmapMatch[1])) {
          out.push(`a=fmtp:${rtpmapMatch[1]} ${videoBitrateParams.join(';')}`);
          existingFmtpPts.add(rtpmapMatch[1]);
        }
      }
      return out;
    }

    if (header.startsWith('m=audio')) {
      const opusPts = new Set<string>();
      for (const line of block) {
        const match = /^a=rtpmap:(\d+)\s+opus\/48000\b/i.exec(line);
        if (match?.[1]) {
          opusPts.add(match[1]);
        }
      }
      const existingFmtpPts = new Set<string>();
      for (const line of block) {
        const match = /^a=fmtp:(\d+)\b/.exec(line);
        if (match?.[1]) {
          existingFmtpPts.add(match[1]);
        }
      }

      const out: string[] = [];
      for (const line of block) {
        const fmtpMatch = /^a=fmtp:(\d+)\b/.exec(line);
        if (fmtpMatch?.[1] && opusPts.has(fmtpMatch[1])) {
          out.push(mergeFmtpLine(line, audioStripPrefixes, audioStereoParams));
          continue;
        }
        out.push(line);

        const rtpmapMatch = /^a=rtpmap:(\d+)\s+opus\/48000\b/i.exec(line);
        if (rtpmapMatch?.[1] && !existingFmtpPts.has(rtpmapMatch[1])) {
          out.push(
            `a=fmtp:${rtpmapMatch[1]} minptime=10;useinbandfec=1;${audioStereoParams.join(';')}`
          );
          existingFmtpPts.add(rtpmapMatch[1]);
        }
      }
      return out;
    }

    return block;
  });

  return tunedBlocks.flat().join(eol);
}

let cachedSoftwareRenderer: boolean | null = null;

export function isSoftwareGraphicsRenderer(): boolean {
  if (cachedSoftwareRenderer !== null) return cachedSoftwareRenderer;
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    cachedSoftwareRenderer = false;
    return false;
  }
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (/jsdom/i.test(ua)) {
    cachedSoftwareRenderer = false;
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl2') || canvas.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) {
      cachedSoftwareRenderer = /chrome|chromium|edg/i.test(ua);
      return cachedSoftwareRenderer;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = ext
      ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '')
      : String(gl.getParameter(gl.RENDERER) ?? '');
    cachedSoftwareRenderer = /swiftshader|llvmpipe|software|basic render/i.test(renderer);
    return cachedSoftwareRenderer;
  } catch {
    cachedSoftwareRenderer = false;
    return false;
  }
}

export function scoreVideoCodecMime(mime: string, preferSoftwareFast: boolean): number {
  const lower = mime.toLowerCase();
  if (preferSoftwareFast) {
    if (lower === 'video/vp8') return 0;
    if (lower === 'video/vp9') return 1;
    if (lower === 'video/h264') return 2;
    if (lower === 'video/av1') return 3;
    return 4;
  }
  if (lower === 'video/h264') return 0;
  if (lower === 'video/vp8') return 1;
  if (lower === 'video/vp9') return 2;
  if (lower === 'video/av1') return 3;
  return 4;
}

function preferHighQualityCodecs(pc: RTCPeerConnection): void {
  if (
    typeof RTCRtpSender === 'undefined' ||
    typeof RTCRtpSender.getCapabilities !== 'function' ||
    typeof pc.getTransceivers !== 'function'
  ) {
    return;
  }
  const caps = RTCRtpSender.getCapabilities('video');
  if (!caps?.codecs?.length) return;

  const preferSoftwareFast = isSoftwareGraphicsRenderer();
  const ordered = [...caps.codecs].sort(
    (a, b) =>
      scoreVideoCodecMime(a.mimeType, preferSoftwareFast) -
      scoreVideoCodecMime(b.mimeType, preferSoftwareFast)
  );
  for (const transceiver of pc.getTransceivers()) {
    const kind = transceiver.sender?.track?.kind ?? transceiver.receiver?.track?.kind;
    if (kind === 'video' && typeof transceiver.setCodecPreferences === 'function') {
      try {
        transceiver.setCodecPreferences(ordered);
      } catch {
        // Browser or driver rejected custom codec order; fall back cleanly
      }
    }
  }
}

interface HostPeerEntry {
  pc: RTCPeerConnection;
  pendingIce: RTCIceCandidateInit[];
}

export interface WebRtcManagerCallbacks {
  sendWs: (event: WsClientEvent) => void;
  onLocalStreamChange: (stream: MediaStream | null) => void;
  onRemoteStreamChange: (stream: MediaStream | null) => void;
  onViewerStateChange: (state: StreamViewerConnectionState) => void;
  onHostStreamEndedUnexpectedly: () => void;
  onWarning?: (message: string) => void;
  onError: (message: string) => void;
}

function isUserCancelError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === 'NotAllowedError' || err.name === 'AbortError') return true;
  return /permission denied|user denied|canceled|cancelled|dismissed/i.test(err.message);
}

export class WebRtcScreenStreamManager {
  private localStream: MediaStream | null = null;
  private activeStreamId: string | null = null;
  private activeQuality: StreamQuality = '1080p30';
  private readonly hostPeers = new Map<string, HostPeerEntry>();

  private viewerPeer: RTCPeerConnection | null = null;
  private viewerStreamId: string | null = null;
  private viewerTracks = new Map<string, MediaStreamTrack>();
  private viewerPendingIceByStream = new Map<string, RTCIceCandidateInit[]>();
  private signalQueue: Promise<void> = Promise.resolve();
  private viewerDisconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private viewerConnectTimeout: ReturnType<typeof setTimeout> | null = null;
  private viewerRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private viewerRetryCount = 0;
  private remoteStream: MediaStream | null = null;
  private lastStatsSample: { peerId: string; bytes: number; timestamp: number } | null = null;

  constructor(private readonly callbacks: WebRtcManagerCallbacks) {}

  setActiveStreamMeta(streamId: string | null, quality: StreamQuality): void {
    this.activeStreamId = streamId;
    if (!this.localStream) {
      this.activeQuality = quality;
    }
  }

  private async captureScreen(
    quality: StreamQuality,
    captureAudio = true
  ): Promise<{ stream: MediaStream; hasAudio: boolean }> {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getDisplayMedia !== 'function'
    ) {
      throw new Error(
        'Seu navegador não suporta transmissão de tela (use Chrome, Edge ou Firefox no computador).'
      );
    }
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('WebRTC não está disponível neste navegador.');
    }

    const preset = QUALITY_PRESETS[quality];
    const videoConstraints = {
      width: { ideal: preset.width, max: preset.width },
      height: { ideal: preset.height, max: preset.height },
      frameRate: { ideal: preset.frameRate, max: preset.frameRate },
    };
    const primaryConstraints: DisplayMediaStreamOptions & Record<string, unknown> = {
      video: videoConstraints,
      audio: captureAudio
        ? {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            channelCount: 2,
            sampleRate: 48_000,
          }
        : false,
      selfBrowserSurface: 'exclude',
      surfaceSwitching: 'exclude',
      systemAudio: 'exclude',
    };

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia(primaryConstraints);
    } catch (err) {
      if (captureAudio && !isUserCancelError(err)) {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: videoConstraints,
          audio: false,
        });
        this.callbacks.onWarning?.(
          'O navegador/sistema não pôde conectar o áudio desta janela (comum durante call). Transmitindo vídeo sem áudio — dica: escolha uma Guia do navegador para enviar som.'
        );
      } else {
        throw err;
      }
    }

    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack) {
      if ('contentHint' in videoTrack) {
        try {
          videoTrack.contentHint = 'motion';
        } catch {
          // ignore read-only contentHint on older browsers
        }
      }
      videoTrack.addEventListener(
        'ended',
        () => {
          if (this.localStream === stream) {
            this.stopHosting(true);
            this.callbacks.onHostStreamEndedUnexpectedly();
          }
        },
        { once: true }
      );
    }

    return {
      stream,
      hasAudio: stream.getAudioTracks().length > 0,
    };
  }

  private closeHostPeers(): void {
    for (const entry of this.hostPeers.values()) {
      try {
        entry.pc.close();
      } catch {
        // ignore
      }
    }
    this.hostPeers.clear();
    this.lastStatsSample = null;
  }

  private stopLocalMediaTracks(stream: MediaStream | null): void {
    if (!stream) return;
    for (const track of stream.getTracks()) {
      try {
        track.stop();
      } catch {
        // ignore
      }
    }
  }

  async startHosting(quality: StreamQuality, captureAudio = true): Promise<void> {
    this.closeHostPeers();
    this.stopLocalMediaTracks(this.localStream);
    this.localStream = null;
    this.callbacks.onLocalStreamChange(null);

    const { stream, hasAudio } = await this.captureScreen(quality, captureAudio);
    this.localStream = stream;
    this.activeQuality = quality;
    this.callbacks.onLocalStreamChange(stream);
    this.callbacks.sendWs({
      type: 'stream:start',
      payload: { quality, hasAudio },
    });
  }

  async switchScreen(quality: StreamQuality, captureAudio = true): Promise<void> {
    const prevStream = this.localStream;
    const prevHasAudio = Boolean(prevStream && prevStream.getAudioTracks().length > 0);
    const { stream: nextStream, hasAudio: nextHasAudio } = await this.captureScreen(
      quality,
      captureAudio
    );

    // If audio track topology changed (e.g. switched from silent window to tab with audio),
    // renegotiate cleanly with a fresh stream:start so viewers subscribe to the new m-lines.
    if (!prevStream || !this.activeStreamId || prevHasAudio !== nextHasAudio) {
      this.closeHostPeers();
      this.stopLocalMediaTracks(prevStream);
      this.localStream = nextStream;
      this.activeQuality = quality;
      this.callbacks.onLocalStreamChange(nextStream);
      this.callbacks.sendWs({
        type: 'stream:start',
        payload: { quality, hasAudio: nextHasAudio },
      });
      return;
    }

    const nextVideo = nextStream.getVideoTracks()[0] ?? null;
    const nextAudio = nextStream.getAudioTracks()[0] ?? null;

    const replacePromises: Array<Promise<void>> = [];
    for (const entry of this.hostPeers.values()) {
      for (const sender of entry.pc.getSenders()) {
        if (sender.track?.kind === 'video' && nextVideo) {
          replacePromises.push(sender.replaceTrack(nextVideo));
        } else if (sender.track?.kind === 'audio' && nextAudio) {
          replacePromises.push(sender.replaceTrack(nextAudio));
        }
      }
    }

    await Promise.allSettled(replacePromises);
    this.localStream = nextStream;
    this.activeQuality = quality;
    await this.rebalanceAllHostPeers();
    this.callbacks.onLocalStreamChange(nextStream);
    this.stopLocalMediaTracks(prevStream);
  }

  async updateQuality(quality: StreamQuality): Promise<void> {
    this.activeQuality = quality;
    const preset = QUALITY_PRESETS[quality];
    const videoTrack = this.localStream?.getVideoTracks()[0];
    if (videoTrack && typeof videoTrack.applyConstraints === 'function') {
      try {
        await videoTrack.applyConstraints({
          width: { ideal: preset.width, max: preset.width },
          height: { ideal: preset.height, max: preset.height },
          frameRate: { ideal: preset.frameRate, max: preset.frameRate },
        });
      } catch {
        // Some sources disallow dynamic capture constraint changes; encoding parameters still adjust
      }
    }
    await this.rebalanceAllHostPeers();
  }

  private async rebalanceAllHostPeers(): Promise<void> {
    await Promise.allSettled(
      Array.from(this.hostPeers.values(), (entry) => this.applyPeerEncodingParameters(entry.pc))
    );
  }

  private async applyPeerEncodingParameters(pc: RTCPeerConnection): Promise<void> {
    if (typeof pc.getSenders !== 'function') return;
    const preset = QUALITY_PRESETS[this.activeQuality] ?? QUALITY_PRESETS['1080p30'];
    const maxBitrate = computeEffectiveBitrateBps(preset, Math.max(1, this.hostPeers.size));

    for (const sender of pc.getSenders()) {
      if (
        typeof sender.getParameters !== 'function' ||
        typeof sender.setParameters !== 'function'
      ) {
        continue;
      }

      if (sender.track?.kind === 'video') {
        const params = sender.getParameters();
        const baseEncoding = params.encodings?.[0] ?? {};
        try {
          await sender.setParameters({
            ...params,
            degradationPreference: 'maintain-framerate',
            encodings: [
              {
                ...baseEncoding,
                maxBitrate,
                maxFramerate: preset.frameRate,
                scaleResolutionDownBy: 1,
                priority: 'high',
                networkPriority: 'high',
              },
            ],
          } as RTCRtpSendParameters);
        } catch {
          try {
            await sender.setParameters({
              ...params,
              degradationPreference: 'maintain-framerate',
              encodings: [
                {
                  ...baseEncoding,
                  maxBitrate,
                  maxFramerate: preset.frameRate,
                  scaleResolutionDownBy: 1,
                },
              ],
            });
          } catch {
            try {
              await sender.setParameters({
                ...params,
                encodings: [{ ...baseEncoding, maxBitrate }],
              });
            } catch {
              // Ignore if sender is not active or browser blocks pre-negotiation setParameters
            }
          }
        }
      } else if (sender.track?.kind === 'audio') {
        const params = sender.getParameters();
        const baseEncoding = params.encodings?.[0] ?? {};
        try {
          await sender.setParameters({
            ...params,
            encodings: [{ ...baseEncoding, maxBitrate: 128_000 }],
          });
        } catch {
          // Ignore audio parameter errors on older browsers
        }
      }
    }
  }

  async handleViewerJoined(streamId: string, viewerId: string): Promise<void> {
    if (!this.localStream) return;
    this.activeStreamId = streamId;
    this.handleViewerLeft(viewerId);

    const pc = new RTCPeerConnection({
      iceServers: ICE_SERVERS,
      iceCandidatePoolSize: 4,
    });
    const entry: HostPeerEntry = { pc, pendingIce: [] };
    this.hostPeers.set(viewerId, entry);

    for (const track of this.localStream.getTracks()) {
      pc.addTrack(track, this.localStream);
    }
    preferHighQualityCodecs(pc);
    await this.rebalanceAllHostPeers();

    pc.onicecandidate = (evt) => {
      if (!evt.candidate || this.hostPeers.get(viewerId)?.pc !== pc) return;
      this.callbacks.sendWs({
        type: 'stream:signal',
        payload: {
          targetParticipantId: viewerId,
          streamId,
          signal: {
            kind: 'ice',
            candidate: {
              candidate: evt.candidate.candidate,
              sdpMid: evt.candidate.sdpMid,
              sdpMLineIndex: evt.candidate.sdpMLineIndex,
            },
          },
        },
      });
    };

    pc.onconnectionstatechange = () => {
      if (this.hostPeers.get(viewerId)?.pc !== pc) return;
      if (pc.connectionState === 'connected') {
        void this.applyPeerEncodingParameters(pc);
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        this.handleViewerLeft(viewerId);
      }
    };

    try {
      const offer = await pc.createOffer();
      const rawSdp = offer.sdp ?? '';
      const tunedSdp = rawSdp
        ? tuneSdpForQuality(rawSdp, this.activeQuality, this.hostPeers.size)
        : rawSdp;
      try {
        await pc.setLocalDescription({ type: offer.type, sdp: tunedSdp });
      } catch {
        await pc.setLocalDescription(offer);
      }
      const finalSdp = pc.localDescription?.sdp || tunedSdp || rawSdp;
      if (!finalSdp || this.hostPeers.get(viewerId)?.pc !== pc) return;
      this.callbacks.sendWs({
        type: 'stream:signal',
        payload: {
          targetParticipantId: viewerId,
          streamId,
          signal: { kind: 'offer', sdp: finalSdp },
        },
      });
    } catch {
      this.handleViewerLeft(viewerId);
      this.callbacks.onError('Falha ao negociar vídeo com um participante.');
    }
  }

  handleViewerLeft(viewerId: string): void {
    const entry = this.hostPeers.get(viewerId);
    if (!entry) return;
    try {
      entry.pc.close();
    } catch {
      // ignore
    }
    this.hostPeers.delete(viewerId);
    if (this.lastStatsSample?.peerId === viewerId) {
      this.lastStatsSample = null;
    }
    if (this.hostPeers.size > 0) {
      void this.rebalanceAllHostPeers();
    }
  }

  startViewing(): void {
    if (typeof RTCPeerConnection === 'undefined') {
      this.callbacks.onViewerStateChange('failed');
      this.callbacks.onError('WebRTC não é suportado neste navegador.');
      return;
    }
    this.viewerRetryCount = 0;
    this.closeViewerPeer();
    this.callbacks.onViewerStateChange('connecting');
    this.callbacks.sendWs({ type: 'stream:join', payload: {} });
  }

  stopViewing(notifyServer = true): void {
    const hadPeer = Boolean(this.viewerPeer || this.remoteStream || this.viewerStreamId);
    this.viewerRetryCount = 0;
    this.closeViewerPeer();
    this.callbacks.onViewerStateChange('idle');
    if (notifyServer && hadPeer) {
      this.callbacks.sendWs({ type: 'stream:leave', payload: {} });
    }
  }

  private clearViewerTimers(): void {
    if (this.viewerDisconnectTimer) {
      clearTimeout(this.viewerDisconnectTimer);
      this.viewerDisconnectTimer = null;
    }
    if (this.viewerConnectTimeout) {
      clearTimeout(this.viewerConnectTimeout);
      this.viewerConnectTimeout = null;
    }
    if (this.viewerRetryTimer) {
      clearTimeout(this.viewerRetryTimer);
      this.viewerRetryTimer = null;
    }
  }

  private scheduleViewerReconnectOrFail(pc: RTCPeerConnection, streamId: string): void {
    if (this.viewerPeer !== pc) return;
    this.clearViewerTimers();
    if (this.viewerRetryCount < 1 && this.viewerStreamId === streamId) {
      this.viewerRetryCount += 1;
      this.callbacks.onViewerStateChange('connecting');
      this.viewerRetryTimer = setTimeout(() => {
        this.viewerRetryTimer = null;
        if (this.viewerPeer !== pc || this.viewerStreamId !== streamId) return;
        this.callbacks.sendWs({ type: 'stream:join', payload: {} });
      }, 1_200);
      return;
    }
    this.callbacks.onViewerStateChange('failed');
  }

  private closeViewerPeer(): void {
    this.clearViewerTimers();
    if (this.viewerPeer) {
      try {
        this.viewerPeer.close();
      } catch {
        // ignore
      }
      this.viewerPeer = null;
    }
    this.viewerStreamId = null;
    this.viewerTracks.clear();
    this.viewerPendingIceByStream.clear();
    this.lastStatsSample = null;
    if (this.remoteStream) {
      this.remoteStream = null;
      this.callbacks.onRemoteStreamChange(null);
    }
  }

  handleSignal(
    fromParticipantId: string,
    streamId: string,
    signal: StreamSignalPayload
  ): Promise<void> {
    const next = this.signalQueue
      .then(() => this.processSignal(fromParticipantId, streamId, signal))
      .catch(() => {});
    this.signalQueue = next;
    return next;
  }

  private async processSignal(
    fromParticipantId: string,
    streamId: string,
    signal: StreamSignalPayload
  ): Promise<void> {
    if (signal.kind === 'offer') {
      await this.handleOffer(fromParticipantId, streamId, signal.sdp);
      return;
    }

    if (signal.kind === 'answer') {
      const entry = this.hostPeers.get(fromParticipantId);
      if (!entry || this.activeStreamId !== streamId) return;
      try {
        await entry.pc.setRemoteDescription({ type: 'answer', sdp: signal.sdp });
        await this.applyPeerEncodingParameters(entry.pc);
        for (const cand of entry.pendingIce) {
          try {
            await entry.pc.addIceCandidate(cand);
          } catch {
            // ignore stale ICE
          }
        }
        entry.pendingIce = [];
      } catch {
        this.handleViewerLeft(fromParticipantId);
      }
      return;
    }

    if (signal.kind === 'ice') {
      const candidateInit: RTCIceCandidateInit = {
        candidate: signal.candidate.candidate,
        sdpMid: signal.candidate.sdpMid ?? undefined,
        sdpMLineIndex: signal.candidate.sdpMLineIndex ?? undefined,
      };

      const hostEntry = this.hostPeers.get(fromParticipantId);
      if (hostEntry && this.activeStreamId === streamId) {
        if (hostEntry.pc.remoteDescription) {
          try {
            await hostEntry.pc.addIceCandidate(candidateInit);
          } catch {
            // ignore ICE errors
          }
        } else if (hostEntry.pendingIce.length < 64) {
          hostEntry.pendingIce.push(candidateInit);
        }
        return;
      }

      if (this.viewerPeer && this.viewerStreamId === streamId && this.viewerPeer.remoteDescription) {
        try {
          await this.viewerPeer.addIceCandidate(candidateInit);
        } catch {
          // ignore ICE errors
        }
      } else {
        const list = this.viewerPendingIceByStream.get(streamId) ?? [];
        if (list.length < 64) {
          list.push(candidateInit);
          this.viewerPendingIceByStream.set(streamId, list);
        }
      }
    }
  }

  private emitUpdatedViewerStream(pc: RTCPeerConnection): void {
    if (this.viewerPeer !== pc) return;
    const tracks = Array.from(this.viewerTracks.values());
    const nextStream = new MediaStream(tracks);
    this.remoteStream = nextStream;
    this.callbacks.onRemoteStreamChange(nextStream);
    if (tracks.some((t) => t.kind === 'video') || (tracks.length > 0 && pc.connectionState === 'connected')) {
      this.viewerRetryCount = 0;
      this.clearViewerTimers();
      this.callbacks.onViewerStateChange('connected');
    }
  }

  private async handleOffer(
    hostParticipantId: string,
    streamId: string,
    sdp: string
  ): Promise<void> {
    const preservedIce = this.viewerPendingIceByStream.get(streamId) ?? [];
    this.closeViewerPeer();

    const pc = new RTCPeerConnection({
      iceServers: ICE_SERVERS,
      iceCandidatePoolSize: 4,
    });
    this.viewerPeer = pc;
    this.viewerStreamId = streamId;
    if (preservedIce.length > 0) {
      this.viewerPendingIceByStream.set(streamId, preservedIce);
    }
    this.callbacks.onViewerStateChange('connecting');

    this.viewerConnectTimeout = setTimeout(() => {
      if (this.viewerPeer !== pc) return;
      if (pc.connectionState !== 'connected' && !Array.from(this.viewerTracks.values()).some((t) => t.kind === 'video')) {
        this.scheduleViewerReconnectOrFail(pc, streamId);
      }
    }, 18_000);

    pc.ontrack = (evt) => {
      if (this.viewerPeer !== pc) return;
      if (evt.track) {
        this.viewerTracks.set(evt.track.id, evt.track);
        evt.track.onunmute = () => {
          this.emitUpdatedViewerStream(pc);
        };
      }
      if (evt.streams && evt.streams[0]) {
        for (const streamTrack of evt.streams[0].getTracks()) {
          this.viewerTracks.set(streamTrack.id, streamTrack);
        }
      }
      this.emitUpdatedViewerStream(pc);
    };

    pc.onicecandidate = (evt) => {
      if (!evt.candidate || this.viewerPeer !== pc) return;
      this.callbacks.sendWs({
        type: 'stream:signal',
        payload: {
          targetParticipantId: hostParticipantId,
          streamId,
          signal: {
            kind: 'ice',
            candidate: {
              candidate: evt.candidate.candidate,
              sdpMid: evt.candidate.sdpMid,
              sdpMLineIndex: evt.candidate.sdpMLineIndex,
            },
          },
        },
      });
    };

    pc.onconnectionstatechange = () => {
      if (this.viewerPeer !== pc) return;
      if (pc.connectionState === 'connected') {
        this.viewerRetryCount = 0;
        this.clearViewerTimers();
        this.callbacks.onViewerStateChange('connected');
      } else if (pc.connectionState === 'disconnected') {
        if (!this.viewerDisconnectTimer) {
          this.viewerDisconnectTimer = setTimeout(() => {
            this.viewerDisconnectTimer = null;
            if (
              this.viewerPeer === pc &&
              (pc.connectionState === 'disconnected' || pc.connectionState === 'failed')
            ) {
              this.scheduleViewerReconnectOrFail(pc, streamId);
            }
          }, 4_000);
        }
      } else if (pc.connectionState === 'failed') {
        this.scheduleViewerReconnectOrFail(pc, streamId);
      }
    };

    try {
      await pc.setRemoteDescription({ type: 'offer', sdp });
      const pending = this.viewerPendingIceByStream.get(streamId) ?? [];
      this.viewerPendingIceByStream.delete(streamId);
      for (const cand of pending) {
        try {
          await pc.addIceCandidate(cand);
        } catch {
          // ignore
        }
      }
      const answer = await pc.createAnswer();
      const rawAnswerSdp = answer.sdp ?? '';
      const tunedAnswerSdp = rawAnswerSdp
        ? tuneSdpForQuality(rawAnswerSdp, this.activeQuality, 1)
        : rawAnswerSdp;
      try {
        await pc.setLocalDescription({ type: answer.type, sdp: tunedAnswerSdp });
      } catch {
        await pc.setLocalDescription(answer);
      }
      const finalAnswerSdp = pc.localDescription?.sdp || tunedAnswerSdp || rawAnswerSdp;
      if (!finalAnswerSdp || this.viewerPeer !== pc) return;
      this.callbacks.sendWs({
        type: 'stream:signal',
        payload: {
          targetParticipantId: hostParticipantId,
          streamId,
          signal: { kind: 'answer', sdp: finalAnswerSdp },
        },
      });
    } catch {
      this.clearViewerTimers();
      this.callbacks.onViewerStateChange('failed');
      this.callbacks.onError('Não foi possível conectar ao vídeo P2P (possível bloqueio de rede).');
    }
  }

  private computeHealth(
    rttMs: number | undefined,
    packetsLost: number | undefined,
    packetsTotal: number | undefined
  ): 'good' | 'fair' | 'poor' | undefined {
    if (rttMs === undefined && packetsLost === undefined) return undefined;
    const lossRatio =
      packetsLost !== undefined && packetsTotal !== undefined && packetsTotal > 0
        ? packetsLost / packetsTotal
        : 0;
    if ((rttMs !== undefined && rttMs > 300) || lossRatio > 0.05) {
      return 'poor';
    }
    if ((rttMs !== undefined && rttMs > 140) || lossRatio > 0.02) {
      return 'fair';
    }
    return 'good';
  }

  async getLiveStats(): Promise<StreamLiveStats | null> {
    try {
      type VideoRtpReport = {
        type?: string;
        kind?: string;
        mediaType?: string;
        frameWidth?: number;
        frameHeight?: number;
        framesPerSecond?: number;
        codecId?: string;
        bytesSent?: number;
        bytesReceived?: number;
        packetsLost?: number;
        packetsReceived?: number;
        packetsSent?: number;
        roundTripTime?: number;
        currentRoundTripTime?: number;
        qualityLimitationReason?: string;
        state?: string;
        nominated?: boolean;
        timestamp?: number;
      };

      const readRttFromStats = (stats: RTCStatsReport): number | undefined => {
        let bestRttMs: number | undefined;
        for (const raw of stats.values()) {
          const r = raw as VideoRtpReport;
          if (
            r.type === 'candidate-pair' &&
            (r.nominated || r.state === 'succeeded') &&
            typeof r.currentRoundTripTime === 'number' &&
            Number.isFinite(r.currentRoundTripTime)
          ) {
            const ms = Math.round(r.currentRoundTripTime * 1000);
            if (r.nominated) return ms;
            if (bestRttMs === undefined) bestRttMs = ms;
          }
          if (
            r.type === 'remote-inbound-rtp' &&
            (r.kind === 'video' || r.mediaType === 'video') &&
            typeof r.roundTripTime === 'number' &&
            Number.isFinite(r.roundTripTime)
          ) {
            const ms = Math.round(r.roundTripTime * 1000);
            if (bestRttMs === undefined) bestRttMs = ms;
          }
        }
        return bestRttMs;
      };

      if (this.localStream) {
        let chosenPeerId: string | null = null;
        let chosenPc: RTCPeerConnection | null = null;
        for (const [peerId, entry] of this.hostPeers.entries()) {
          chosenPeerId = peerId;
          chosenPc = entry.pc;
          if (entry.pc.connectionState === 'connected') break;
        }
        if (chosenPc && chosenPeerId && typeof chosenPc.getStats === 'function') {
          const stats = await chosenPc.getStats();
          let bestOutbound: VideoRtpReport | null = null;
          let remoteLost: number | undefined;
          for (const raw of stats.values()) {
            const r = raw as VideoRtpReport;
            if (r.type === 'outbound-rtp' && (r.kind === 'video' || r.mediaType === 'video')) {
              if (
                !bestOutbound ||
                (r.frameWidth ?? 0) > (bestOutbound.frameWidth ?? 0) ||
                (r.bytesSent ?? 0) > (bestOutbound.bytesSent ?? 0)
              ) {
                bestOutbound = r;
              }
            } else if (
              r.type === 'remote-inbound-rtp' &&
              (r.kind === 'video' || r.mediaType === 'video') &&
              typeof r.packetsLost === 'number'
            ) {
              remoteLost = Math.max(0, r.packetsLost);
            }
          }
          if (bestOutbound) {
            const width = Number(bestOutbound.frameWidth ?? 0);
            const height = Number(bestOutbound.frameHeight ?? 0);
            const fps = Math.round(Number(bestOutbound.framesPerSecond ?? 0));
            const bytes = Number(bestOutbound.bytesSent ?? 0);
            const ts = Number(bestOutbound.timestamp ?? performance.now());
            const rttMs = readRttFromStats(stats);
            const totalPackets = Number(bestOutbound.packetsSent ?? 0) + (remoteLost ?? 0);
            const health = this.computeHealth(rttMs, remoteLost, totalPackets);
            const rawLimitation = bestOutbound.qualityLimitationReason;
            const limitationReason: StreamLiveStats['limitationReason'] =
              rawLimitation === 'cpu' ||
              rawLimitation === 'bandwidth' ||
              rawLimitation === 'other' ||
              rawLimitation === 'none'
                ? rawLimitation
                : undefined;
            let codec: string | null = null;
            if (bestOutbound.codecId) {
              const codecReport = stats.get(bestOutbound.codecId) as { mimeType?: string } | undefined;
              if (codecReport?.mimeType) {
                codec = codecReport.mimeType.replace(/^video\//i, '').toUpperCase();
              }
            }
            let bitrateKbps = 0;
            if (
              this.lastStatsSample &&
              this.lastStatsSample.peerId === chosenPeerId &&
              ts > this.lastStatsSample.timestamp &&
              bytes >= this.lastStatsSample.bytes
            ) {
              const dtSec = (ts - this.lastStatsSample.timestamp) / 1000;
              if (dtSec > 0.1) {
                bitrateKbps = Math.round(((bytes - this.lastStatsSample.bytes) * 8) / dtSec / 1000);
              }
            }
            this.lastStatsSample = { peerId: chosenPeerId, bytes, timestamp: ts };
            if (width > 0 || bitrateKbps > 0) {
              return {
                width,
                height,
                fps,
                bitrateKbps,
                codec,
                ...(rttMs !== undefined ? { rttMs } : {}),
                ...(remoteLost !== undefined ? { packetsLost: remoteLost } : {}),
                ...(health ? { health } : {}),
                ...(limitationReason ? { limitationReason } : {}),
              };
            }
          }
        }
        const trackSettings = this.localStream.getVideoTracks()[0]?.getSettings?.();
        if (trackSettings?.width && trackSettings?.height) {
          return {
            width: trackSettings.width,
            height: trackSettings.height,
            fps: Math.round(trackSettings.frameRate ?? 0),
            bitrateKbps: 0,
            codec: null,
          };
        }
        return null;
      }

      if (this.viewerPeer && typeof this.viewerPeer.getStats === 'function') {
        const stats = await this.viewerPeer.getStats();
        let bestInbound: VideoRtpReport | null = null;
        for (const raw of stats.values()) {
          const r = raw as VideoRtpReport;
          if (r.type === 'inbound-rtp' && (r.kind === 'video' || r.mediaType === 'video')) {
            if (
              !bestInbound ||
              (r.frameWidth ?? 0) > (bestInbound.frameWidth ?? 0) ||
              (r.bytesReceived ?? 0) > (bestInbound.bytesReceived ?? 0)
            ) {
              bestInbound = r;
            }
          }
        }
        if (bestInbound) {
          const width = Number(bestInbound.frameWidth ?? 0);
          const height = Number(bestInbound.frameHeight ?? 0);
          const fps = Math.round(Number(bestInbound.framesPerSecond ?? 0));
          const bytes = Number(bestInbound.bytesReceived ?? 0);
          const ts = Number(bestInbound.timestamp ?? performance.now());
          const rttMs = readRttFromStats(stats);
          const packetsLost =
            typeof bestInbound.packetsLost === 'number'
              ? Math.max(0, bestInbound.packetsLost)
              : undefined;
          const totalPackets = Number(bestInbound.packetsReceived ?? 0) + (packetsLost ?? 0);
          const health = this.computeHealth(rttMs, packetsLost, totalPackets);
          let codec: string | null = null;
          if (bestInbound.codecId) {
            const codecReport = stats.get(bestInbound.codecId) as { mimeType?: string } | undefined;
            if (codecReport?.mimeType) {
              codec = codecReport.mimeType.replace(/^video\//i, '').toUpperCase();
            }
          }
          let bitrateKbps = 0;
          const viewerKey = `viewer:${this.viewerStreamId ?? ''}`;
          if (
            this.lastStatsSample &&
            this.lastStatsSample.peerId === viewerKey &&
            ts > this.lastStatsSample.timestamp &&
            bytes >= this.lastStatsSample.bytes
          ) {
            const dtSec = (ts - this.lastStatsSample.timestamp) / 1000;
            if (dtSec > 0.1) {
              bitrateKbps = Math.round(((bytes - this.lastStatsSample.bytes) * 8) / dtSec / 1000);
            }
          }
          this.lastStatsSample = { peerId: viewerKey, bytes, timestamp: ts };
          if (width > 0 || bitrateKbps > 0) {
            return {
              width,
              height,
              fps,
              bitrateKbps,
              codec,
              ...(rttMs !== undefined ? { rttMs } : {}),
              ...(packetsLost !== undefined ? { packetsLost } : {}),
              ...(health ? { health } : {}),
            };
          }
        }
      }
      return null;
    } catch {
      return null;
    }
  }

  stopHosting(notifyServer = true): void {
    const hadStream = Boolean(this.localStream || this.activeStreamId);
    this.closeHostPeers();
    this.stopLocalMediaTracks(this.localStream);
    this.localStream = null;
    this.activeStreamId = null;
    this.lastStatsSample = null;
    this.callbacks.onLocalStreamChange(null);
    if (notifyServer && hadStream) {
      this.callbacks.sendWs({ type: 'stream:stop', payload: {} });
    }
  }

  dispose(): void {
    this.stopHosting(false);
    this.stopViewing(false);
    this.lastStatsSample = null;
  }
}
