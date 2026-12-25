import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  HelpCircle,
  Maximize2,
  Minimize2,
  MonitorPlay,
  PictureInPicture2,
  Radio,
  RefreshCw,
  Scan,
  ScreenShare,
  ScreenShareOff,
  Tv,
  Volume2,
  VolumeX,
  Wifi,
  X,
} from 'lucide-react';
import { REACTION_EMOJIS, STREAM_MAX_VIEWERS, type StreamQuality } from '@doomsday/shared';
import { usePageVisible } from '../../hooks/usePageVisible';
import { useReactions, useRoom } from '../../store/RoomContext';
import {
  isSoftwareGraphicsRenderer,
  type StreamLiveStats,
} from './webrtcStreamManager';

function formatQualityLabel(q: StreamQuality): string {
  if (q === '1080p60') return '1080p 60fps';
  if (q === '1080p30') return '1080p 30fps';
  return '720p 30fps';
}

function formatStatsBadge(
  stats: StreamLiveStats | null,
  videoEl: HTMLVideoElement | null
): string | null {
  const width = stats?.width || videoEl?.videoWidth || 0;
  const height = stats?.height || videoEl?.videoHeight || 0;
  if (width <= 0 || height <= 0) return null;
  const parts: string[] = [`${width}×${height}`];
  if (stats?.fps && stats.fps > 0) {
    parts.push(`${stats.fps}fps`);
  }
  if (stats && stats.bitrateKbps >= 100) {
    parts.push(`${(stats.bitrateKbps / 1000).toFixed(1)} Mbps`);
  }
  if (stats?.codec) {
    parts.push(stats.codec);
  }
  return parts.join(' • ');
}

function getHealthMeta(stats: StreamLiveStats | null): {
  label: string;
  className: string;
} | null {
  if (!stats?.health) return null;
  const rttSuffix = typeof stats.rttMs === 'number' ? ` • ${stats.rttMs}ms` : '';
  if (stats.health === 'poor') {
    return {
      label: `Instável${rttSuffix}`,
      className: 'bg-red-500/20 border-red-400/50 text-red-200',
    };
  }
  if (stats.health === 'fair') {
    return {
      label: `Sinal Médio${rttSuffix}`,
      className: 'bg-zinc-800/90 border-zinc-500/60 text-zinc-200',
    };
  }
  return {
    label: `Sinal Ótimo${rttSuffix}`,
    className: 'bg-rose-500/15 border-rose-500/40 text-rose-100',
  };
}

const QUALITY_CARDS: ReadonlyArray<{
  id: StreamQuality;
  title: string;
  subtitle: string;
  badge?: string;
}> = [
  {
    id: '720p30',
    title: '720p • 30fps',
    subtitle: 'Mais leve • ideal p/ 4–6 pessoas ou 4G',
  },
  {
    id: '1080p30',
    title: '1080p • 30fps',
    subtitle: 'Full HD nítido • melhor equilíbrio',
    badge: 'Recomendado',
  },
  {
    id: '1080p60',
    title: '1080p • 60fps',
    subtitle: 'Ultra fluido • ideal p/ 1–3 pessoas',
  },
];

export function LiveStreamPanel() {
  const {
    room,
    me,
    isSoloMode,
    streamState,
    streamSetupOpen,
    setStreamSetupOpen,
    isBroadcasting,
    isWatchingStream,
    streamViewerStatus,
    localMediaStream,
    remoteMediaStream,
    startScreenShare,
    switchScreenShare,
    updateScreenShareQuality,
    getStreamLiveStats,
    stopScreenShare,
    joinScreenShare,
    leaveScreenShare,
    sendReaction,
    sendPauseRequest,
    showToast,
  } = useRoom();
  const { floatingReactions, reactionsMuted } = useReactions();

  const [qualityChoice, setQualityChoice] = useState<StreamQuality>('1080p30');
  const [includeAudio, setIncludeAudio] = useState(true);
  const [starting, setStarting] = useState(false);
  const [showHostPreview, setShowHostPreview] = useState(false);
  const [previewExpanded, setPreviewExpanded] = useState(false);
  const [cinemaMode, setCinemaMode] = useState(false);
  const [fitMode, setFitMode] = useState<'contain' | 'cover'>('contain');
  const [showHostHelp, setShowHostHelp] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isHostFullscreen, setIsHostFullscreen] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [liveStats, setLiveStats] = useState<StreamLiveStats | null>(null);
  const pageVisible = usePageVisible();
  const [pauseWhenTabHidden, setPauseWhenTabHidden] = useState(true);
  const [inPip, setInPip] = useState(false);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const theaterRef = useRef<HTMLDivElement | null>(null);
  const hostTheaterRef = useRef<HTMLDivElement | null>(null);
  const hudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const softwareRendererMode = isSoftwareGraphicsRenderer();
  const viewerPausedForTab = Boolean(
    isWatchingStream && pauseWhenTabHidden && !pageVisible && !inPip
  );

  const pipSupported =
    typeof document !== 'undefined' &&
    'pictureInPictureEnabled' in document &&
    Boolean(document.pictureInPictureEnabled);

  const wakeHud = useCallback(() => {
    setHudVisible(true);
    if (hudTimerRef.current) {
      clearTimeout(hudTimerRef.current);
    }
    hudTimerRef.current = setTimeout(() => {
      setHudVisible(false);
    }, 2_600);
  }, []);

  useEffect(() => {
    if (!isFullscreen && !isHostFullscreen) {
      if (hudTimerRef.current) {
        clearTimeout(hudTimerRef.current);
        hudTimerRef.current = null;
      }
      setHudVisible(true);
      return;
    }
    wakeHud();
    return () => {
      if (hudTimerRef.current) {
        clearTimeout(hudTimerRef.current);
        hudTimerRef.current = null;
      }
    };
  }, [isFullscreen, isHostFullscreen, wakeHud]);

  useEffect(() => {
    const el = localVideoRef.current;
    if (!el) return;
    if (!pageVisible || (!showHostPreview && !isHostFullscreen) || !localMediaStream) {
      el.pause();
      el.srcObject = null;
      return;
    }
    el.srcObject = localMediaStream;
    void el.play().catch(() => {});
  }, [localMediaStream, showHostPreview, previewExpanded, isHostFullscreen, pageVisible]);

  useEffect(() => {
    const el = remoteVideoRef.current;
    if (!el) {
      setInPip(false);
      return;
    }
    const onEnterPip = () => setInPip(true);
    const onLeavePip = () => setInPip(false);
    el.addEventListener('enterpictureinpicture', onEnterPip);
    el.addEventListener('leavepictureinpicture', onLeavePip);
    return () => {
      el.removeEventListener('enterpictureinpicture', onEnterPip);
      el.removeEventListener('leavepictureinpicture', onLeavePip);
    };
  }, [remoteMediaStream]);

  useEffect(() => {
    const el = remoteVideoRef.current;
    const videoTracks = remoteMediaStream?.getVideoTracks() ?? [];
    for (const track of videoTracks) {
      track.enabled = !viewerPausedForTab;
    }
    if (!el) return;
    if (!remoteMediaStream) {
      el.pause();
      el.srcObject = null;
      setAutoplayBlocked(false);
      return;
    }
    if (viewerPausedForTab) {
      el.pause();
      el.srcObject = null;
      return;
    }
    if (el.srcObject !== remoteMediaStream) {
      el.srcObject = remoteMediaStream;
    }
    el.volume = volume;
    el.muted = muted;
    void el
      .play()
      .then(() => setAutoplayBlocked(false))
      .catch(() => {
        el.muted = true;
        setMuted(true);
        setAutoplayBlocked(true);
        void el.play().catch(() => {});
      });
  }, [remoteMediaStream, viewerPausedForTab]);

  useEffect(() => {
    const el = remoteVideoRef.current;
    if (!el) return;
    el.volume = volume;
    el.muted = muted;
  }, [volume, muted]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement && theaterRef.current === document.fullscreenElement));
      setIsHostFullscreen(Boolean(document.fullscreenElement && hostTheaterRef.current === document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(() => {
    const activeStream =
      isBroadcasting || (isWatchingStream && streamViewerStatus === 'connected');
    if (!activeStream) {
      setLiveStats(null);
      return;
    }
    if (!pageVisible) {
      return;
    }
    let cancelled = false;
    const poll = async () => {
      const next = await getStreamLiveStats();
      if (!cancelled) {
        setLiveStats(next);
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 3_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [pageVisible, isBroadcasting, isWatchingStream, streamViewerStatus, getStreamLiveStats]);

  const toggleFullscreen = useCallback(async () => {
    const container = theaterRef.current;
    if (!container) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await container.requestFullscreen();
      }
    } catch {
      // ignore fullscreen denial
    }
  }, []);

  const toggleHostFullscreen = useCallback(async () => {
    const container = hostTheaterRef.current;
    if (!container) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await container.requestFullscreen();
      }
    } catch {
      // ignore fullscreen denial
    }
  }, []);

  const togglePictureInPicture = useCallback(async (videoEl: HTMLVideoElement | null) => {
    if (!videoEl || !pipSupported) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await videoEl.requestPictureInPicture();
      }
    } catch {
      // ignore PiP denial
    }
  }, [pipSupported]);

  useEffect(() => {
    const activePlayer = isWatchingStream || isHostFullscreen;
    if (!activePlayer) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase();
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable ||
        document.querySelector('[role="dialog"]')
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'f') {
        e.preventDefault();
        if (isWatchingStream) void toggleFullscreen();
        else void toggleHostFullscreen();
      } else if (key === 'z') {
        e.preventDefault();
        setFitMode((m) => (m === 'contain' ? 'cover' : 'contain'));
      } else if (isWatchingStream && key === 'm') {
        e.preventDefault();
        setMuted((m) => !m);
      } else if (isWatchingStream && e.key === 'ArrowUp') {
        e.preventDefault();
        setMuted(false);
        setVolume((v) => Math.min(1, Math.round((v + 0.1) * 100) / 100));
      } else if (isWatchingStream && e.key === 'ArrowDown') {
        e.preventDefault();
        setVolume((v) => {
          const next = Math.max(0, Math.round((v - 0.1) * 100) / 100);
          if (next === 0) setMuted(true);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isWatchingStream, isHostFullscreen, toggleFullscreen, toggleHostFullscreen]);

  if (!room || isSoloMode || (!streamSetupOpen && !streamState?.active && !isBroadcasting)) {
    return null;
  }

  const anotherHostStreaming = Boolean(
    streamState?.active && streamState.hostParticipantId && streamState.hostParticipantId !== me?.id
  );

  const handleStart = async () => {
    setStarting(true);
    try {
      await startScreenShare(qualityChoice, includeAudio);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg && !/permission denied|notallowederror|user denied|cancel|dismiss|aborted/i.test(msg)) {
        showToast(msg, 'error');
      }
    } finally {
      setStarting(false);
    }
  };

  const handleSwitch = async () => {
    setStarting(true);
    try {
      await switchScreenShare(qualityChoice, includeAudio);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg && !/permission denied|notallowederror|user denied|cancel|dismiss|aborted/i.test(msg)) {
        showToast(msg, 'error');
      }
    } finally {
      setStarting(false);
    }
  };

  const handleQualityChange = async (q: StreamQuality) => {
    setQualityChoice(q);
    await updateScreenShareQuality(q);
  };

  const handleEnableBlockedAudio = () => {
    const el = remoteVideoRef.current;
    if (!el) return;
    el.muted = false;
    setMuted(false);
    void el
      .play()
      .then(() => setAutoplayBlocked(false))
      .catch(() => {});
  };

  const viewerCount = streamState?.viewerCount ?? 0;
  const maxViewers = streamState?.maxViewers ?? STREAM_MAX_VIEWERS;
  const streamIsFull = viewerCount >= maxViewers;
  const activeQuality = streamState?.quality ?? qualityChoice;
  const hostStatsText = formatStatsBadge(liveStats, localVideoRef.current);
  const viewerStatsText = formatStatsBadge(liveStats, remoteVideoRef.current);
  const healthMeta = getHealthMeta(liveStats);
  const volumePercent = muted ? 0 : Math.round(volume * 100);
  const objectFitClass = fitMode === 'cover' ? 'object-cover' : 'object-contain';

  return (
    <section
      aria-label="Transmissão ao Vivo da Sala"
      className="mb-5 rounded-2xl glass-panel border border-rose-500/40 p-4 sm:p-5 shadow-2xl space-y-3"
    >
      {/* Host pre-broadcast setup */}
      {me?.isHost && streamSetupOpen && !isBroadcasting && !anotherHostStreaming && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/45 flex items-center justify-center text-rose-200 shrink-0">
                <MonitorPlay className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display text-lg sm:text-xl font-bold uppercase tracking-wider text-white">
                  Transmitir Tela na Sala (P2P)
                </h3>
                <p className="text-xs text-zinc-400">
                  Compartilhe uma guia ou janela direto para a galera assistir em modo cinema aqui no site.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setStreamSetupOpen(false)}
              aria-label="Fechar configuração de transmissão"
              className="p-2 rounded-xl bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-700 text-zinc-400 hover:text-white transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-2">
            <span className="block text-[11px] font-bold uppercase tracking-wider text-zinc-300">
              Escolha a qualidade
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {QUALITY_CARDS.map((card) => {
                const active = qualityChoice === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => setQualityChoice(card.id)}
                    className={`text-left p-3 rounded-xl border transition active:scale-[0.98] cursor-pointer space-y-1 ${
                      active
                        ? 'bg-rose-500/20 border-crimson-400 shadow-sm shadow-rose-950/60'
                        : 'bg-obsidian-950/90 border-zinc-800 hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-sm font-bold uppercase tracking-wide text-white">
                        {card.title}
                      </span>
                      {card.badge && (
                        <span className="px-1.5 py-0.5 rounded-full bg-rose-600/30 border border-rose-400/50 text-[9px] font-bold uppercase tracking-wider text-rose-100">
                          {card.badge}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-400 leading-snug">{card.subtitle}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-obsidian-950/90 border border-zinc-800 text-xs text-zinc-200 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeAudio}
              onChange={(e) => setIncludeAudio(e.target.checked)}
              className="mt-0.5 accent-rose-500"
            />
            <span>
              <strong>Capturar áudio da guia</strong>{' '}
              <span className="text-zinc-400">
                (estéreo 128 kbps ao escolher uma Guia do navegador; se o áudio falhar em chamada, transmite só o vídeo automaticamente.)
              </span>
            </span>
          </label>

          <div className="rounded-xl bg-sky-500/10 border border-sky-400/30 px-3.5 py-2.5 text-xs text-sky-100">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
              <ul className="space-y-1">
                <li>
                  <strong>Modo gratuito P2P (máx. {STREAM_MAX_VIEWERS} espectadores):</strong> envio direto do navegador do Host; acima de ~6 pessoas ou em 4G/CGNAT restrito pode travar.
                </li>
                <li>
                  <strong>Tela preta (Disney+ / Prime):</strong> desative <em>&ldquo;Usar aceleração gráfica quando disponível&rdquo;</em> no Chrome/Edge e reinicie (ou use Firefox), e marque <strong>&ldquo;Compartilhar áudio da guia&rdquo;</strong>.
                </li>
                {softwareRendererMode && (
                  <li className="text-rose-100">
                    <strong>Modo CPU/DRM detectado:</strong> priorizando FPS estável (VP8) e prévia local desligada para evitar travar em 15 fps.
                  </li>
                )}
              </ul>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={starting}
              onClick={() => void handleStart()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-crimson-400 disabled:opacity-50 text-white text-xs font-bold uppercase tracking-wider shadow-lg shadow-rose-950/60 transition cursor-pointer"
            >
              <ScreenShare className="w-4 h-4" />
              {starting ? 'Abrindo seletor...' : 'Iniciar Transmissão de Tela'}
            </button>
            <button
              type="button"
              onClick={() => setStreamSetupOpen(false)}
              className="px-3.5 py-2.5 rounded-xl bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-700 text-zinc-300 text-xs font-semibold transition cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Host active broadcast bar & preview */}
      {isBroadcasting && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-500/20 border border-red-400/50 text-red-300 text-[11px] font-bold uppercase tracking-wider">
                <span className="w-2 h-2 rounded-full bg-red-400 animate-pulse" />
                AO VIVO
              </span>
              <div
                role="group"
                aria-label="Qualidade ao vivo"
                className="inline-flex items-center gap-1 p-0.5 rounded-full bg-obsidian-950 border border-zinc-700"
              >
                {(['720p30', '1080p30', '1080p60'] as const).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void handleQualityChange(q)}
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                      activeQuality === q
                        ? 'bg-rose-600 text-white'
                        : 'text-zinc-300 hover:text-white'
                    }`}
                  >
                    {q === '1080p60' ? '1080p 60' : q === '1080p30' ? '1080p 30' : '720p 30'}
                  </button>
                ))}
              </div>
              {hostStatsText && (
                <span className="px-2 py-0.5 rounded-full bg-obsidian-950 border border-rose-500/40 text-[11px] font-mono text-rose-200">
                  {hostStatsText}
                </span>
              )}
              {healthMeta && (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold ${healthMeta.className}`}
                >
                  <Wifi className="w-3 h-3" />
                  {healthMeta.label}
                </span>
              )}
              {liveStats?.limitationReason === 'cpu' && (
                <span className="px-2 py-0.5 rounded-full bg-red-500/20 border border-red-400/50 text-[11px] font-semibold text-red-200">
                  CPU no limite — tente 720p
                </span>
              )}
              {liveStats?.limitationReason === 'bandwidth' && (
                <span className="px-2 py-0.5 rounded-full bg-red-500/20 border border-red-400/50 text-[11px] font-semibold text-red-200">
                  Upload limitado — tente 720p
                </span>
              )}
              {streamState?.hasAudio ? (
                <span className="px-2 py-0.5 rounded-full border text-[11px] font-semibold bg-rose-500/15 border-rose-500/40 text-rose-200">
                  Áudio ativo
                </span>
              ) : (
                <button
                  type="button"
                  disabled={starting}
                  onClick={() => void handleSwitch()}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold bg-sky-500/15 hover:bg-sky-500/25 border-sky-400/40 text-sky-100 transition cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className="w-3 h-3" />
                  Sem áudio — Trocar p/ Guia c/ Áudio
                </button>
              )}
              <span className="px-2 py-0.5 rounded-full bg-obsidian-950 border border-zinc-700 text-[11px] font-semibold text-rose-200">
                {viewerCount} / {maxViewers} assistindo
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={starting}
                onClick={() => void handleSwitch()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-700 text-zinc-200 text-xs font-semibold transition cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Trocar Tela
              </button>
              <button
                type="button"
                onClick={() => setShowHostPreview((v) => !v)}
                className="px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-700 text-zinc-300 text-xs font-semibold transition cursor-pointer"
              >
                {showHostPreview ? 'Ocultar Prévia' : 'Mostrar Prévia'}
              </button>
              {showHostPreview && localMediaStream && (
                <>
                  <button
                    type="button"
                    onClick={() => setFitMode((m) => (m === 'contain' ? 'cover' : 'contain'))}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition cursor-pointer ${
                      fitMode === 'cover'
                        ? 'bg-rose-500/20 border-crimson-400 text-rose-100'
                        : 'bg-obsidian-950 hover:bg-obsidian-700 border-zinc-700 text-zinc-300'
                    }`}
                    title="Alternar entre ajustar ou preencher a tela (atalho Z)"
                  >
                    <Scan className="w-3.5 h-3.5" />
                    {fitMode === 'cover' ? 'Ajustar' : 'Preencher'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewExpanded((v) => !v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-700 text-rose-200 text-xs font-semibold transition cursor-pointer"
                  >
                    {previewExpanded ? (
                      <Minimize2 className="w-3.5 h-3.5" />
                    ) : (
                      <Maximize2 className="w-3.5 h-3.5" />
                    )}
                    {previewExpanded ? 'Compactar' : 'Expandir'}
                  </button>
                  {pipSupported && (
                    <button
                      type="button"
                      onClick={() => void togglePictureInPicture(localVideoRef.current)}
                      title="Abrir prévia em janela flutuante (PiP)"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-700 text-zinc-200 text-xs font-semibold transition cursor-pointer"
                    >
                      <PictureInPicture2 className="w-3.5 h-3.5" />
                      PiP
                    </button>
                  )}
                </>
              )}
              {localMediaStream && (
                <button
                  type="button"
                  onClick={() => void toggleHostFullscreen()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-crimson-400 text-white text-xs font-bold transition cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  Assistir em Tela Cheia
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowHostHelp((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-600 text-zinc-200 text-xs font-semibold transition cursor-pointer"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                Tela Preta?
              </button>
              <button
                type="button"
                onClick={stopScreenShare}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 border border-red-400/50 text-red-200 text-xs font-bold uppercase tracking-wider transition cursor-pointer"
              >
                <ScreenShareOff className="w-3.5 h-3.5" />
                Encerrar
              </button>
            </div>
          </div>

          {showHostHelp && (
            <div className="rounded-xl bg-sky-500/10 border border-sky-400/35 px-3.5 py-2.5 text-xs text-sky-100 space-y-1">
              <p>
                <strong>Prévia ficou preta?</strong> Desative{' '}
                <em>&ldquo;Usar aceleração gráfica quando disponível&rdquo;</em> nas configurações do
                Chrome/Edge e reinicie o navegador (ou use o Firefox), e marque{' '}
                <strong>&ldquo;Compartilhar áudio da guia&rdquo;</strong>.
              </p>
              <p className="text-sky-200/85">
                <strong>Barras ou bordas?</strong> Use <strong>Preencher</strong> (tecla Z) ou clique em <strong>Assistir em Tela Cheia</strong> (tecla F) após dar tela cheia no player do filme.
              </p>
            </div>
          )}

          {localMediaStream && (
            <div className={showHostPreview || isHostFullscreen ? 'space-y-1.5' : ''}>
              <div
                ref={hostTheaterRef}
                onMouseMove={isHostFullscreen ? wakeHud : undefined}
                onPointerDown={isHostFullscreen ? wakeHud : undefined}
                onTouchStart={isHostFullscreen ? wakeHud : undefined}
                className={
                  isHostFullscreen
                    ? `relative w-screen h-screen bg-black flex items-center justify-center overflow-hidden ${!hudVisible ? 'cursor-none' : ''}`
                    : showHostPreview
                      ? `relative rounded-xl overflow-hidden bg-black border transition-all ${
                          previewExpanded
                            ? 'border-rose-500/45 w-full'
                            : 'border-zinc-800 w-full max-w-5xl mx-auto'
                        }`
                      : 'w-0 h-0 overflow-hidden opacity-0 pointer-events-none'
                }
              >
                <video
                  ref={localVideoRef}
                  muted
                  playsInline
                  autoPlay
                  onDoubleClick={() => void toggleHostFullscreen()}
                  title="Clique duas vezes para Tela Cheia"
                  className={
                    isHostFullscreen
                      ? `w-full h-full ${objectFitClass} bg-black`
                      : `w-full aspect-video ${objectFitClass} bg-black ${
                          previewExpanded ? 'max-h-[75vh]' : 'max-h-[52vh]'
                        }`
                  }
                />

                {isHostFullscreen && !reactionsMuted && floatingReactions.length > 0 && (
                  <div
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-16 top-14 pointer-events-none overflow-hidden"
                  >
                    {floatingReactions.map((item) => (
                      <div
                        key={item.id}
                        style={{ left: `${item.xPercent}%` }}
                        className="absolute bottom-0 reaction-float flex flex-col items-center"
                      >
                        <span className="text-4xl drop-shadow-lg">{item.emoji}</span>
                        <span className="px-2 py-0.5 rounded-full bg-black/75 text-[10px] text-rose-100 font-semibold whitespace-nowrap">
                          {item.byName}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {isHostFullscreen && (
                  <div
                    className={`absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-black/85 via-black/40 to-transparent transition-opacity duration-200 flex flex-wrap items-center justify-between gap-2 ${
                      hudVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-500/20 border border-red-400/50 text-red-300 text-[11px] font-bold uppercase tracking-wider">
                        <span className="w-2 h-2 rounded-full bg-red-400 animate-pulse" />
                        AO VIVO
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-black/70 border border-zinc-700 text-[11px] font-semibold text-rose-200">
                        {viewerCount}/{maxViewers} assistindo
                      </span>
                      {hostStatsText && (
                        <span className="px-2 py-0.5 rounded-full bg-black/70 border border-zinc-700 text-[11px] font-mono text-rose-200">
                          {hostStatsText}
                        </span>
                      )}
                      {healthMeta && (
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold ${healthMeta.className}`}
                        >
                          <Wifi className="w-3 h-3" />
                          {healthMeta.label}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      {REACTION_EMOJIS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => sendReaction(emoji)}
                          aria-label={`Reagir ${emoji}`}
                          className="w-7 h-7 rounded-lg bg-obsidian-950/90 hover:bg-rose-500/20 border border-zinc-700 text-sm flex items-center justify-center transition active:scale-95 cursor-pointer"
                        >
                          {emoji}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setFitMode((m) => (m === 'contain' ? 'cover' : 'contain'))}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-obsidian-950/90 border border-zinc-700 text-zinc-200 text-xs font-semibold cursor-pointer"
                      >
                        <Scan className="w-3.5 h-3.5" />
                        {fitMode === 'cover' ? 'Ajustar' : 'Preencher'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleHostFullscreen()}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600/30 hover:bg-rose-600/45 border border-crimson-400/55 text-rose-100 text-xs font-semibold cursor-pointer"
                      >
                        <Minimize2 className="w-3.5 h-3.5" />
                        Sair
                      </button>
                    </div>
                  </div>
                )}
              </div>
              {showHostPreview && (
                <p className="text-[11px] text-zinc-400 text-center">
                  Prévia local • Atalhos: <strong>F</strong> Tela Cheia • <strong>Z</strong> Ajustar/Preencher
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Viewer view */}
      {!isBroadcasting && streamState?.active && (
        <div className="space-y-3">
          {!isWatchingStream ? (
            <div className="rounded-xl bg-gradient-to-r from-obsidian-950 via-rose-950/25 to-obsidian-950 border border-rose-500/35 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-rose-500/20 border border-rose-500/45 flex items-center justify-center text-rose-200 shrink-0">
                  <Tv className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-red-500/20 border border-red-400/50 text-red-300 text-[10px] font-bold uppercase tracking-wider">
                      <Radio className="w-3 h-3 animate-pulse" />
                      Ao Vivo
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-obsidian-950 border border-zinc-700 text-[10px] font-semibold text-zinc-300">
                      {formatQualityLabel(streamState.quality)}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-obsidian-950 border border-zinc-700 text-[10px] font-semibold text-rose-200">
                      {viewerCount}/{maxViewers} assistindo
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-obsidian-950 border border-zinc-700 text-[10px] font-semibold text-zinc-300">
                      {streamState.hasAudio ? 'Com áudio' : 'Sem áudio'}
                    </span>
                  </div>
                  <h3 className="font-display text-lg sm:text-xl font-bold uppercase text-white">
                    {streamState.hostName ?? 'Host'} está transmitindo agora
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Modo cinema P2P com reações ao vivo, tela cheia e janela flutuante (PiP).
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={streamIsFull}
                onClick={joinScreenShare}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-rose-600 hover:bg-crimson-400 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold uppercase tracking-wider shadow-lg shadow-rose-950/60 transition cursor-pointer shrink-0"
              >
                <MonitorPlay className="w-4 h-4" />
                {streamIsFull
                  ? `Lotada (${viewerCount}/${maxViewers})`
                  : 'Assistir Agora'}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div
                ref={theaterRef}
                onMouseMove={isFullscreen ? wakeHud : undefined}
                onPointerDown={isFullscreen ? wakeHud : undefined}
                onTouchStart={isFullscreen ? wakeHud : undefined}
                className={
                  isFullscreen
                    ? `relative w-screen h-screen bg-black flex items-center justify-center overflow-hidden ${!hudVisible ? 'cursor-none' : ''}`
                    : 'relative rounded-2xl overflow-hidden bg-black border border-rose-500/45 shadow-2xl'
                }
              >
                <video
                  ref={remoteVideoRef}
                  playsInline
                  autoPlay
                  onDoubleClick={() => void toggleFullscreen()}
                  title="Clique duas vezes para Tela Cheia"
                  className={
                    isFullscreen
                      ? `w-full h-full ${objectFitClass} bg-black`
                      : cinemaMode
                        ? `w-full aspect-video max-h-[88vh] ${objectFitClass} bg-black`
                        : `w-full aspect-video max-h-[78vh] ${objectFitClass} bg-black`
                  }
                />

                {/* Top live overlay HUD */}
                {streamViewerStatus === 'connected' && (
                  <div
                    className={`absolute inset-x-0 top-0 p-3 sm:p-4 bg-gradient-to-b from-black/80 via-black/35 to-transparent transition-opacity duration-200 flex flex-wrap items-center justify-between gap-2 pointer-events-none ${
                      isFullscreen && !hudVisible ? 'opacity-0' : 'opacity-100'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-red-500/25 border border-red-400/50 text-red-200 text-[10px] font-bold uppercase tracking-wider">
                        <span className="w-1.5 h-1.5 rounded-full bg-red-400 animate-pulse" />
                        AO VIVO
                      </span>
                      <span className="text-xs font-semibold text-white drop-shadow">
                        {streamState.hostName ?? 'Host'}
                      </span>
                      {viewerStatsText && (
                        <span className="px-2 py-0.5 rounded-full bg-black/65 border border-white/15 text-[10px] font-mono text-rose-100">
                          {viewerStatsText}
                        </span>
                      )}
                    </div>
                    {healthMeta && (
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold backdrop-blur-xs ${healthMeta.className}`}
                      >
                        <Wifi className="w-3 h-3" />
                        {healthMeta.label}
                      </span>
                    )}
                  </div>
                )}

                {isFullscreen && !reactionsMuted && floatingReactions.length > 0 && (
                  <div
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-16 top-14 pointer-events-none overflow-hidden"
                  >
                    {floatingReactions.map((item) => (
                      <div
                        key={item.id}
                        style={{ left: `${item.xPercent}%` }}
                        className="absolute bottom-0 reaction-float flex flex-col items-center"
                      >
                        <span className="text-4xl drop-shadow-lg">{item.emoji}</span>
                        <span className="px-2 py-0.5 rounded-full bg-black/75 text-[10px] text-rose-100 font-semibold whitespace-nowrap">
                          {item.byName}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {isFullscreen && streamViewerStatus === 'connected' && (
                  <div
                    className={`absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-black/85 via-black/40 to-transparent transition-opacity duration-200 flex flex-wrap items-center justify-between gap-2 ${
                      hudVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setMuted((m) => !m)}
                        aria-label={muted ? 'Ativar áudio' : 'Silenciar áudio'}
                        className="p-2 rounded-lg bg-obsidian-950/90 border border-zinc-700 text-zinc-200 hover:text-white cursor-pointer"
                      >
                        {muted || volume === 0 ? (
                          <VolumeX className="w-4 h-4" />
                        ) : (
                          <Volume2 className="w-4 h-4" />
                        )}
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={muted ? 0 : volume}
                        onChange={(e) => {
                          const next = Number(e.target.value);
                          setVolume(next);
                          if (next > 0 && muted) setMuted(false);
                        }}
                        aria-label="Volume em tela cheia"
                        className="w-24 accent-rose-500 cursor-pointer"
                      />
                      <span className="text-[11px] font-mono text-zinc-200 tabular-nums w-9">
                        {volumePercent}%
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {REACTION_EMOJIS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => sendReaction(emoji)}
                          aria-label={`Reagir ${emoji}`}
                          className="w-7 h-7 rounded-lg bg-obsidian-950/90 hover:bg-rose-500/20 border border-zinc-700 text-sm flex items-center justify-center transition active:scale-95 cursor-pointer"
                        >
                          {emoji}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setFitMode((m) => (m === 'contain' ? 'cover' : 'contain'))}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-obsidian-950/90 border border-zinc-700 text-zinc-200 text-xs font-semibold cursor-pointer"
                      >
                        <Scan className="w-3.5 h-3.5" />
                        {fitMode === 'cover' ? 'Ajustar' : 'Preencher'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleFullscreen()}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600/30 hover:bg-rose-600/45 border border-crimson-400/55 text-rose-100 text-xs font-semibold cursor-pointer"
                      >
                        <Minimize2 className="w-3.5 h-3.5" />
                        Sair
                      </button>
                    </div>
                  </div>
                )}

                {streamViewerStatus === 'connecting' && (
                  <div className="absolute inset-0 bg-black/75 flex flex-col items-center justify-center gap-2 p-4 text-center">
                    <div className="w-7 h-7 rounded-full border-2 border-crimson-400 border-t-transparent animate-spin" />
                    <p className="text-xs font-semibold text-zinc-200">
                      Conectando ao vídeo do Host (P2P)...
                    </p>
                  </div>
                )}

                {streamViewerStatus === 'failed' && (
                  <div className="absolute inset-0 bg-black/85 flex flex-col items-center justify-center gap-3 p-4 text-center">
                    <p className="text-sm font-bold text-red-300">
                      Não foi possível conectar ao vídeo P2P
                    </p>
                    <p className="text-xs text-zinc-400 max-w-md">
                      Algumas redes 4G ou CGNAT restritas bloqueiam conexão direta. Tente reconectar
                      ou peça para o Host reduzir para 720p.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={joinScreenShare}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-crimson-400 text-white text-xs font-bold uppercase tracking-wider cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Reconectar
                      </button>
                      <button
                        type="button"
                        onClick={leaveScreenShare}
                        className="px-3.5 py-2 rounded-xl bg-obsidian-950 border border-zinc-700 text-zinc-300 text-xs font-semibold cursor-pointer"
                      >
                        Sair
                      </button>
                    </div>
                  </div>
                )}

                {autoplayBlocked && remoteMediaStream && streamViewerStatus === 'connected' && (
                  <div className="absolute inset-0 bg-black/55 flex items-center justify-center p-4">
                    <button
                      type="button"
                      onClick={handleEnableBlockedAudio}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-crimson-400 text-white text-xs font-bold uppercase tracking-wider shadow-lg cursor-pointer"
                    >
                      <Volume2 className="w-4 h-4" />
                      Ativar Áudio da Transmissão
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-500/20 border border-red-400/50 text-red-300 text-[11px] font-bold uppercase tracking-wider">
                    <span className="w-2 h-2 rounded-full bg-red-400 animate-pulse" />
                    AO VIVO
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-obsidian-950 border border-zinc-700 text-[11px] font-mono text-rose-200">
                    {viewerStatsText ?? formatQualityLabel(streamState.quality)}
                  </span>
                  <span className="text-xs text-zinc-300 font-semibold tabular-nums">
                    {viewerCount}/{maxViewers}
                  </span>

                  <button
                    type="button"
                    onClick={() => setMuted((m) => !m)}
                    aria-label={muted ? 'Ativar áudio' : 'Silenciar áudio'}
                    className="p-2 rounded-lg bg-obsidian-950 border border-zinc-700 text-zinc-300 hover:text-white cursor-pointer"
                  >
                    {muted || volume === 0 ? (
                      <VolumeX className="w-4 h-4" />
                    ) : (
                      <Volume2 className="w-4 h-4" />
                    )}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={muted ? 0 : volume}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setVolume(next);
                      if (next > 0 && muted) setMuted(false);
                    }}
                    aria-label="Volume da transmissão"
                    className="w-20 sm:w-24 accent-rose-500 cursor-pointer"
                  />
                  <span className="text-[11px] font-mono text-zinc-400 tabular-nums w-8">
                    {volumePercent}%
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {REACTION_EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => sendReaction(emoji)}
                      aria-label={`Reagir ${emoji}`}
                      className="w-7 h-7 rounded-lg bg-obsidian-950 hover:bg-rose-500/20 border border-zinc-700 text-sm flex items-center justify-center transition active:scale-95 cursor-pointer"
                    >
                      {emoji}
                    </button>
                  ))}

                  {room.watchSession && (
                    <button
                      type="button"
                      onClick={() => sendPauseRequest('')}
                      className="px-2.5 py-1.5 rounded-lg bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-600 text-zinc-200 text-xs font-semibold cursor-pointer"
                    >
                      Pedir Pausa ⏸
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setFitMode((m) => (m === 'contain' ? 'cover' : 'contain'))}
                    title="Alternar ajustar ou preencher (atalho Z)"
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                      fitMode === 'cover'
                        ? 'bg-rose-500/20 border-crimson-400 text-rose-100'
                        : 'bg-obsidian-950 hover:bg-obsidian-700 border-zinc-700 text-zinc-300'
                    }`}
                  >
                    <Scan className="w-3.5 h-3.5" />
                    {fitMode === 'cover' ? 'Ajustar' : 'Preencher'}
                  </button>

                  {pipSupported && (
                    <button
                      type="button"
                      onClick={() => void togglePictureInPicture(remoteVideoRef.current)}
                      title="Janela flutuante (PiP)"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-700 text-zinc-300 text-xs font-semibold cursor-pointer"
                    >
                      <PictureInPicture2 className="w-3.5 h-3.5" />
                      PiP
                    </button>
                  )}

                  {!isFullscreen && (
                    <button
                      type="button"
                      onClick={() => setCinemaMode((v) => !v)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                        cinemaMode
                          ? 'bg-rose-500/20 border-crimson-400 text-rose-100'
                          : 'bg-obsidian-950 hover:bg-obsidian-700 border-zinc-700 text-zinc-300'
                      }`}
                    >
                      <Tv className="w-3.5 h-3.5" />
                      Cinema
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void toggleFullscreen()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600/25 hover:bg-rose-600/40 border border-crimson-400/50 text-rose-100 text-xs font-semibold cursor-pointer"
                  >
                    {isFullscreen ? (
                      <Minimize2 className="w-3.5 h-3.5" />
                    ) : (
                      <Maximize2 className="w-3.5 h-3.5" />
                    )}
                    Tela Cheia
                  </button>
                  <button
                    type="button"
                    onClick={leaveScreenShare}
                    className="px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-red-500/15 border border-zinc-700 hover:border-red-400/40 text-zinc-300 hover:text-red-300 text-xs font-semibold cursor-pointer"
                  >
                    Sair
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
                <p>
                  Atalhos do player: <strong>F</strong> Tela Cheia • <strong>M</strong> Mudo •{' '}
                  <strong>Z</strong> Preencher/Ajustar • <strong>↑/↓</strong> Volume
                </p>
                <label className="inline-flex items-center gap-1.5 text-zinc-400 hover:text-zinc-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    data-testid="pause-on-tab-hidden-toggle"
                    checked={pauseWhenTabHidden}
                    onChange={(e) => setPauseWhenTabHidden(e.target.checked)}
                    className="rounded border-zinc-600 bg-obsidian-950 accent-rose-500 cursor-pointer"
                  />
                  <span>Pausar ao sair da aba</span>
                </label>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
