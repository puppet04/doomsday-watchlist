import type {
  StreamQuality,
  StreamSignalPayload,
  WsClientEvent,
} from '@doomsday/shared';

export type StreamViewerConnectionState = 'idle' | 'connecting' | 'connected' | 'failed';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

const QUALITY_PRESETS: Record<
  StreamQuality,
  { width: number; height: number; frameRate: number; maxBitrate: number }
> = {
  '720p30': { width: 1280, height: 720, frameRate: 30, maxBitrate: 1_800_000 },
  '1080p30': { width: 1920, height: 1080, frameRate: 30, maxBitrate: 3_200_000 },
};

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
  private activeQuality: StreamQuality = '720p30';
  private readonly hostPeers = new Map<string, HostPeerEntry>();

  private viewerPeer: RTCPeerConnection | null = null;
  private viewerStreamId: string | null = null;
  private viewerTracks = new Map<string, MediaStreamTrack>();
  private viewerPendingIceByStream = new Map<string, RTCIceCandidateInit[]>();
  private signalQueue: Promise<void> = Promise.resolve();
  private viewerDisconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private viewerConnectTimeout: ReturnType<typeof setTimeout> | null = null;
  private remoteStream: MediaStream | null = null;

  constructor(private readonly callbacks: WebRtcManagerCallbacks) {}

  setActiveStreamMeta(streamId: string | null, quality: StreamQuality): void {
    this.activeStreamId = streamId;
    this.activeQuality = quality;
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
          }
        : false,
      selfBrowserSurface: 'exclude',
      surfaceSwitching: 'include',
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
    const preset = QUALITY_PRESETS[quality];

    const replacePromises: Array<Promise<void>> = [];
    for (const entry of this.hostPeers.values()) {
      for (const sender of entry.pc.getSenders()) {
        if (sender.track?.kind === 'video' && nextVideo) {
          replacePromises.push(
            sender.replaceTrack(nextVideo).then(async () => {
              await this.applyVideoBitrate(sender, preset.maxBitrate);
            })
          );
        } else if (sender.track?.kind === 'audio' && nextAudio) {
          replacePromises.push(sender.replaceTrack(nextAudio));
        }
      }
    }

    await Promise.allSettled(replacePromises);
    this.localStream = nextStream;
    this.activeQuality = quality;
    this.callbacks.onLocalStreamChange(nextStream);
    this.stopLocalMediaTracks(prevStream);
  }

  private async applyVideoBitrate(
    sender: RTCRtpSender,
    maxBitrate: number
  ): Promise<void> {
    try {
      const params = sender.getParameters();
      if (!params.encodings || params.encodings.length === 0) {
        params.encodings = [{ maxBitrate }];
      } else {
        params.encodings[0] = { ...params.encodings[0], maxBitrate };
      }
      await sender.setParameters(params);
    } catch {
      // Some browsers restrict setParameters before negotiation settles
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

    const preset = QUALITY_PRESETS[this.activeQuality];
    for (const track of this.localStream.getTracks()) {
      const sender = pc.addTrack(track, this.localStream);
      if (track.kind === 'video') {
        void this.applyVideoBitrate(sender, preset.maxBitrate);
      }
    }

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
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        if (this.hostPeers.get(viewerId)?.pc === pc) {
          this.handleViewerLeft(viewerId);
        }
      }
    };

    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      if (!offer.sdp || this.hostPeers.get(viewerId)?.pc !== pc) return;
      this.callbacks.sendWs({
        type: 'stream:signal',
        payload: {
          targetParticipantId: viewerId,
          streamId,
          signal: { kind: 'offer', sdp: offer.sdp },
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
  }

  startViewing(): void {
    if (typeof RTCPeerConnection === 'undefined') {
      this.callbacks.onViewerStateChange('failed');
      this.callbacks.onError('WebRTC não é suportado neste navegador.');
      return;
    }
    this.closeViewerPeer();
    this.callbacks.onViewerStateChange('connecting');
    this.callbacks.sendWs({ type: 'stream:join', payload: {} });
  }

  stopViewing(notifyServer = true): void {
    const hadPeer = Boolean(this.viewerPeer || this.remoteStream || this.viewerStreamId);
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
        this.callbacks.onViewerStateChange('failed');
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
              this.callbacks.onViewerStateChange('failed');
            }
          }, 6_000);
        }
      } else if (pc.connectionState === 'failed') {
        this.clearViewerTimers();
        this.callbacks.onViewerStateChange('failed');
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
      await pc.setLocalDescription(answer);
      if (!answer.sdp || this.viewerPeer !== pc) return;
      this.callbacks.sendWs({
        type: 'stream:signal',
        payload: {
          targetParticipantId: hostParticipantId,
          streamId,
          signal: { kind: 'answer', sdp: answer.sdp },
        },
      });
    } catch {
      this.clearViewerTimers();
      this.callbacks.onViewerStateChange('failed');
      this.callbacks.onError('Não foi possível conectar ao vídeo P2P (possível bloqueio de rede).');
    }
  }

  stopHosting(notifyServer = true): void {
    const hadStream = Boolean(this.localStream || this.activeStreamId);
    this.closeHostPeers();
    this.stopLocalMediaTracks(this.localStream);
    this.localStream = null;
    this.activeStreamId = null;
    this.callbacks.onLocalStreamChange(null);
    if (notifyServer && hadStream) {
      this.callbacks.sendWs({ type: 'stream:stop', payload: {} });
    }
  }

  dispose(): void {
    this.stopHosting(false);
    this.stopViewing(false);
  }
}
