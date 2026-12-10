import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  HelpCircle,
  Maximize2,
  Minimize2,
  MonitorPlay,
  Radio,
  RefreshCw,
  ScreenShare,
  ScreenShareOff,
  Tv,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { REACTION_EMOJIS, STREAM_MAX_VIEWERS, type StreamQuality } from '@doomsday/shared';
import { useRoom } from '../../store/RoomContext';
import type { StreamLiveStats } from './webrtcStreamManager';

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
    floatingReactions,
    reactionsMuted,
    sendReaction,
    sendPauseRequest,
    showToast,
  } = useRoom();

  const [qualityChoice, setQualityChoice] = useState<StreamQuality>('1080p30');
  const [includeAudio, setIncludeAudio] = useState(true);
  const [starting, setStarting] = useState(false);
  const [showHostPreview, setShowHostPreview] = useState(true);
  const [previewExpanded, setPreviewExpanded] = useState(false);
  const [cinemaMode, setCinemaMode] = useState(false);
  const [showHostHelp, setShowHostHelp] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isHostFullscreen, setIsHostFullscreen] = useState(false);
  const [liveStats, setLiveStats] = useState<StreamLiveStats | null>(null);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const theaterRef = useRef<HTMLDivElement | null>(null);
  const hostTheaterRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = localVideoRef.current;
    if (!el) return;
    el.srcObject = localMediaStream;
    if (localMediaStream) {
      void el.play().catch(() => {});
    }
  }, [localMediaStream, showHostPreview, previewExpanded, isHostFullscreen]);

  useEffect(() => {
    const el = remoteVideoRef.current;
    if (!el) return;
    el.srcObject = remoteMediaStream;
    el.volume = volume;
    el.muted = muted;
    if (remoteMediaStream) {
      void el
        .play()
        .then(() => setAutoplayBlocked(false))
        .catch(() => {
          el.muted = true;
          setMuted(true);
          setAutoplayBlocked(true);
          void el.play().catch(() => {});
        });
    } else {
      setAutoplayBlocked(false);
    }
  }, [remoteMediaStream]);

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
    const shouldPoll =
      isBroadcasting || (isWatchingStream && streamViewerStatus === 'connected');
    if (!shouldPoll) {
      setLiveStats(null);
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
    const timer = setInterval(() => void poll(), 2_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [isBroadcasting, isWatchingStream, streamViewerStatus, getStreamLiveStats]);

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

  const toggleFullscreen = async () => {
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
  };

  const toggleHostFullscreen = async () => {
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

  return (
    <section
      aria-label="Transmissão ao Vivo da Sala"
      className="mb-5 rounded-2xl glass-panel border border-emerald-500/35 p-4 sm:p-5 shadow-2xl space-y-3"
    >
      {/* Host pre-broadcast setup */}
      {me?.isHost && streamSetupOpen && !isBroadcasting && !anotherHostStreaming && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-300 shrink-0">
                <MonitorPlay className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-display text-lg font-bold uppercase tracking-wider text-white">
                  Transmitir Tela na Sala (P2P)
                </h3>
                <p className="text-xs text-slate-400">
                  Compartilhe uma guia ou janela direto para os amigos assistirem em Full HD aqui no site.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setStreamSetupOpen(false)}
              aria-label="Fechar configuração de transmissão"
              className="p-2 rounded-xl bg-obsidian-950 hover:bg-slate-800 border border-slate-700 text-slate-400 hover:text-white transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-300 mr-1">
              Qualidade:
            </span>
            <button
              type="button"
              onClick={() => setQualityChoice('720p30')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                qualityChoice === '720p30'
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                  : 'bg-obsidian-950 border-slate-700 text-slate-300 hover:text-white'
              }`}
            >
              720p • 30fps (Economia • 4–6 pessoas)
            </button>
            <button
              type="button"
              onClick={() => setQualityChoice('1080p30')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                qualityChoice === '1080p30'
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                  : 'bg-obsidian-950 border-slate-700 text-slate-300 hover:text-white'
              }`}
            >
              1080p • 30fps (Full HD • Recomendado)
            </button>
            <button
              type="button"
              onClick={() => setQualityChoice('1080p60')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                qualityChoice === '1080p60'
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                  : 'bg-obsidian-950 border-slate-700 text-slate-300 hover:text-white'
              }`}
            >
              1080p • 60fps (Ultra Fluido • 1–3 pessoas)
            </button>
          </div>

          <label className="inline-flex items-start gap-2.5 px-3 py-2 rounded-xl bg-obsidian-950/90 border border-slate-700 text-xs text-slate-200 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeAudio}
              onChange={(e) => setIncludeAudio(e.target.checked)}
              className="mt-0.5 accent-emerald-500"
            />
            <span>
              <strong>Capturar áudio da guia</strong>{' '}
              <span className="text-slate-400">
                (Recomendado ao compartilhar uma Guia do navegador em estéreo 128 kbps. Se escolher Janela/Tela inteira estando em call e der erro de áudio, o site transmite o vídeo automaticamente sem som.)
              </span>
            </span>
          </label>

          <div className="rounded-xl bg-amber-500/10 border border-amber-400/35 px-3.5 py-3 text-xs text-amber-100 space-y-1.5">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p>
                  <strong>Modo gratuito P2P (máx. {STREAM_MAX_VIEWERS} espectadores):</strong> o vídeo vai direto do navegador do Host para cada amigo — sem passar por servidor de mídia. Acima de ~6 pessoas (ou em redes 4G/CGNAT muito restritas), a imagem pode travar ou não conectar.
                </p>
                <p>
                  <strong>Evitando tela preta (Disney+ / Prime / streamings):</strong> navegadores bloqueiam captura de vídeo com proteção DRM quando a aceleração gráfica está ativa. Antes de transmitir: desative <em>&ldquo;Usar aceleração gráfica quando disponível&rdquo;</em> nas configurações do Chrome/Edge e reinicie (ou abra o filme no Firefox), e marque <strong>&ldquo;Compartilhar áudio da guia&rdquo;</strong> ao escolher a janela.
                </p>
                <p className="text-emerald-200/90">
                  <strong>Dica sem bordas (Chrome):</strong> o Chrome sempre mostra a barra &ldquo;Compartilhando esta guia&rdquo; na guia do filme. Para assistir sem essa barra e sem bordas laterais, dê tela cheia no player do filme, volte para esta aba e clique em <strong>Assistir em Tela Cheia</strong> (o som continua normal da guia do filme e você ainda vê as reações dos amigos!).
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={starting}
              onClick={() => void handleStart()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-doom-400 disabled:opacity-50 text-obsidian-950 text-xs font-bold uppercase tracking-wider transition cursor-pointer"
            >
              <ScreenShare className="w-4 h-4" />
              {starting ? 'Abrindo seletor...' : 'Iniciar Transmissão de Tela'}
            </button>
            <button
              type="button"
              onClick={() => setStreamSetupOpen(false)}
              className="px-3.5 py-2.5 rounded-xl bg-obsidian-950 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-semibold transition cursor-pointer"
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
                className="inline-flex items-center gap-1 p-0.5 rounded-full bg-obsidian-950 border border-slate-700"
              >
                {(['720p30', '1080p30', '1080p60'] as const).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void handleQualityChange(q)}
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                      activeQuality === q
                        ? 'bg-emerald-500 text-obsidian-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {q === '1080p60' ? '1080p 60' : q === '1080p30' ? '1080p 30' : '720p 30'}
                  </button>
                ))}
              </div>
              {hostStatsText && (
                <span className="px-2 py-0.5 rounded-full bg-obsidian-950 border border-emerald-500/35 text-[11px] font-mono text-emerald-300">
                  {hostStatsText}
                </span>
              )}
              <span
                className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold ${
                  streamState?.hasAudio
                    ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                    : 'bg-amber-500/15 border-amber-400/40 text-amber-200'
                }`}
              >
                {streamState?.hasAudio
                  ? 'Áudio ativo'
                  : 'Sem áudio — compartilhe uma guia com áudio'}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-obsidian-950 border border-slate-700 text-[11px] font-semibold text-emerald-300">
                {viewerCount} / {maxViewers} assistindo
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={starting}
                onClick={() => void handleSwitch()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold transition cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Trocar Tela
              </button>
              <button
                type="button"
                onClick={() => setShowHostPreview((v) => !v)}
                className="px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-semibold transition cursor-pointer"
              >
                {showHostPreview ? 'Ocultar Prévia' : 'Mostrar Prévia'}
              </button>
              {showHostPreview && localMediaStream && (
                <>
                  <button
                    type="button"
                    onClick={() => setPreviewExpanded((v) => !v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-obsidian-950 hover:bg-slate-800 border border-slate-700 text-emerald-300 text-xs font-semibold transition cursor-pointer"
                  >
                    {previewExpanded ? (
                      <Minimize2 className="w-3.5 h-3.5" />
                    ) : (
                      <Maximize2 className="w-3.5 h-3.5" />
                    )}
                    {previewExpanded ? 'Compactar Prévia' : 'Expandir Prévia'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleHostFullscreen()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-doom-400 text-obsidian-950 text-xs font-bold transition cursor-pointer"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    Assistir em Tela Cheia
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setShowHostHelp((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-obsidian-950 hover:bg-slate-800 border border-amber-400/40 text-amber-200 text-xs font-semibold transition cursor-pointer"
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
                Encerrar Transmissão
              </button>
            </div>
          </div>

          {showHostHelp && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-400/35 px-3.5 py-2.5 text-xs text-amber-100 space-y-1">
              <p>
                <strong>Prévia ficou preta?</strong> É o bloqueio DRM do streaming. Desative{' '}
                <em>&ldquo;Usar aceleração gráfica quando disponível&rdquo;</em> nas configurações do
                Chrome/Edge e reinicie o navegador (ou use o Firefox), e lembre de marcar{' '}
                <strong>&ldquo;Compartilhar áudio da guia&rdquo;</strong>.
              </p>
              <p className="text-amber-200/80">
                <strong>Vendo barras marrons do Chrome?</strong> Dê tela cheia no player do filme na outra guia, volte para esta aba e clique em <strong>Assistir em Tela Cheia</strong> para preencher o monitor inteiro sem bordas.
              </p>
            </div>
          )}

          {showHostPreview && localMediaStream && (
            <div className="space-y-1.5">
              <div
                ref={hostTheaterRef}
                className={
                  isHostFullscreen
                    ? 'relative w-screen h-screen bg-black flex items-center justify-center overflow-hidden'
                    : `relative rounded-xl overflow-hidden bg-black border transition-all ${
                        previewExpanded
                          ? 'border-emerald-500/40 w-full'
                          : 'border-slate-800 w-full max-w-5xl mx-auto'
                      }`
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
                      ? 'w-full h-full object-contain bg-black'
                      : `w-full aspect-video object-contain bg-black ${
                          previewExpanded ? 'max-h-[75vh]' : 'max-h-[52vh]'
                        }`
                  }
                />

                {isHostFullscreen && !reactionsMuted && floatingReactions.length > 0 && (
                  <div
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-16 top-8 pointer-events-none overflow-hidden"
                  >
                    {floatingReactions.map((item) => (
                      <div
                        key={item.id}
                        style={{ left: `${item.xPercent}%` }}
                        className="absolute bottom-0 reaction-float flex flex-col items-center"
                      >
                        <span className="text-4xl drop-shadow-lg">{item.emoji}</span>
                        <span className="px-2 py-0.5 rounded-full bg-black/75 text-[10px] text-emerald-200 font-semibold whitespace-nowrap">
                          {item.byName}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {isHostFullscreen && (
                  <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-black/85 via-black/40 to-transparent opacity-0 hover:opacity-100 focus-within:opacity-100 transition-opacity duration-200 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-500/20 border border-red-400/50 text-red-300 text-[11px] font-bold uppercase tracking-wider">
                        <span className="w-2 h-2 rounded-full bg-red-400 animate-pulse" />
                        AO VIVO
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-black/70 border border-slate-700 text-[11px] font-semibold text-emerald-300">
                        {viewerCount}/{maxViewers} assistindo
                      </span>
                      {hostStatsText && (
                        <span className="px-2 py-0.5 rounded-full bg-black/70 border border-slate-700 text-[11px] font-mono text-emerald-300">
                          {hostStatsText}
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
                          className="w-7 h-7 rounded-lg bg-obsidian-950/90 hover:bg-emerald-500/20 border border-slate-700 text-sm flex items-center justify-center transition active:scale-95 cursor-pointer"
                        >
                          {emoji}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => void toggleHostFullscreen()}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500/25 hover:bg-emerald-500/35 border border-emerald-400/50 text-emerald-200 text-xs font-semibold cursor-pointer"
                      >
                        <Minimize2 className="w-3.5 h-3.5" />
                        Sair da Tela Cheia
                      </button>
                    </div>
                  </div>
                )}
              </div>
              <p className="text-[11px] text-slate-400 text-center">
                Prévia local (clique duas vezes ou em Assistir em Tela Cheia para ver sem a barra/bordas do Chrome e com os emojis da galera — o áudio segue tocando direto da guia do filme).
              </p>
            </div>
          )}
        </div>
      )}

      {/* Viewer view */}
      {!isBroadcasting && streamState?.active && (
        <div className="space-y-3">
          {!isWatchingStream ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-red-500/20 border border-red-400/50 text-red-300 text-[10px] font-bold uppercase tracking-wider">
                    <Radio className="w-3 h-3 animate-pulse" />
                    Ao Vivo
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-obsidian-950 border border-slate-700 text-[10px] font-semibold text-slate-300">
                    {formatQualityLabel(streamState.quality)}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-obsidian-950 border border-slate-700 text-[10px] font-semibold text-emerald-300">
                    {viewerCount}/{maxViewers} assistindo
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-obsidian-950 border border-slate-700 text-[10px] font-semibold text-slate-300">
                    {streamState.hasAudio ? 'Com áudio' : 'Sem áudio'}
                  </span>
                </div>
                <h3 className="font-display text-lg sm:text-xl font-bold uppercase text-white">
                  {streamState.hostName ?? 'Host'} está transmitindo ao vivo
                </h3>
                <p className="text-xs text-slate-400">
                  Transmissão P2P gratuita — até {maxViewers} espectadores simultâneos direto da tela do Host.
                </p>
              </div>

              <button
                type="button"
                disabled={streamIsFull}
                onClick={joinScreenShare}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-doom-400 disabled:opacity-50 disabled:cursor-not-allowed text-obsidian-950 text-xs font-bold uppercase tracking-wider transition cursor-pointer shrink-0"
              >
                <MonitorPlay className="w-4 h-4" />
                {streamIsFull
                  ? `Transmissão lotada (${viewerCount}/${maxViewers})`
                  : 'Assistir Transmissão ao Vivo'}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div
                ref={theaterRef}
                className={
                  isFullscreen
                    ? 'relative w-screen h-screen bg-black flex items-center justify-center overflow-hidden'
                    : 'relative rounded-2xl overflow-hidden bg-black border border-emerald-500/40'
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
                      ? 'w-full h-full object-contain bg-black'
                      : cinemaMode
                        ? 'w-full aspect-video max-h-[88vh] object-contain bg-black'
                        : 'w-full aspect-video max-h-[78vh] object-contain bg-black'
                  }
                />

                {isFullscreen && !reactionsMuted && floatingReactions.length > 0 && (
                  <div
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-16 top-8 pointer-events-none overflow-hidden"
                  >
                    {floatingReactions.map((item) => (
                      <div
                        key={item.id}
                        style={{ left: `${item.xPercent}%` }}
                        className="absolute bottom-0 reaction-float flex flex-col items-center"
                      >
                        <span className="text-4xl drop-shadow-lg">{item.emoji}</span>
                        <span className="px-2 py-0.5 rounded-full bg-black/75 text-[10px] text-emerald-200 font-semibold whitespace-nowrap">
                          {item.byName}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {isFullscreen && streamViewerStatus === 'connected' && (
                  <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-black/85 via-black/40 to-transparent opacity-0 hover:opacity-100 focus-within:opacity-100 transition-opacity duration-200 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setMuted((m) => !m)}
                        aria-label={muted ? 'Ativar áudio' : 'Silenciar áudio'}
                        className="p-2 rounded-lg bg-obsidian-950/90 border border-slate-700 text-slate-200 hover:text-white cursor-pointer"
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
                        className="w-24 accent-emerald-500 cursor-pointer"
                      />
                      {viewerStatsText && (
                        <span className="px-2 py-0.5 rounded-full bg-black/70 border border-slate-700 text-[11px] font-mono text-emerald-300">
                          {viewerStatsText}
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
                          className="w-7 h-7 rounded-lg bg-obsidian-950/90 hover:bg-emerald-500/20 border border-slate-700 text-sm flex items-center justify-center transition active:scale-95 cursor-pointer"
                        >
                          {emoji}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => void toggleFullscreen()}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500/25 hover:bg-emerald-500/35 border border-emerald-400/50 text-emerald-200 text-xs font-semibold cursor-pointer"
                      >
                        <Minimize2 className="w-3.5 h-3.5" />
                        Sair da Tela Cheia
                      </button>
                    </div>
                  </div>
                )}

                {streamViewerStatus === 'connecting' && (
                  <div className="absolute inset-0 bg-black/75 flex flex-col items-center justify-center gap-2 p-4 text-center">
                    <div className="w-7 h-7 rounded-full border-2 border-doom-400 border-t-transparent animate-spin" />
                    <p className="text-xs font-semibold text-slate-200">
                      Conectando ao vídeo do Host (P2P)...
                    </p>
                  </div>
                )}

                {streamViewerStatus === 'failed' && (
                  <div className="absolute inset-0 bg-black/85 flex flex-col items-center justify-center gap-3 p-4 text-center">
                    <p className="text-sm font-bold text-red-300">
                      Não foi possível conectar ao vídeo P2P
                    </p>
                    <p className="text-xs text-slate-400 max-w-md">
                      Algumas redes 4G ou CGNAT restritas bloqueiam conexão direta. Tente reconectar
                      ou peça para o Host reduzir para 720p.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={joinScreenShare}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-doom-400 text-obsidian-950 text-xs font-bold uppercase tracking-wider cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Reconectar
                      </button>
                      <button
                        type="button"
                        onClick={leaveScreenShare}
                        className="px-3.5 py-2 rounded-xl bg-obsidian-950 border border-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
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
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-doom-400 text-obsidian-950 text-xs font-bold uppercase tracking-wider shadow-lg cursor-pointer"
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
                  <span className="px-2 py-0.5 rounded-full bg-obsidian-950 border border-slate-700 text-[11px] font-mono text-emerald-300">
                    {viewerStatsText ?? formatQualityLabel(streamState.quality)}
                  </span>
                  <span className="text-xs text-slate-300 font-semibold">
                    {viewerCount}/{maxViewers}
                  </span>

                  <button
                    type="button"
                    onClick={() => setMuted((m) => !m)}
                    aria-label={muted ? 'Ativar áudio' : 'Silenciar áudio'}
                    className="p-2 rounded-lg bg-obsidian-950 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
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
                    className="w-20 sm:w-24 accent-emerald-500 cursor-pointer"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {REACTION_EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => sendReaction(emoji)}
                      aria-label={`Reagir ${emoji}`}
                      className="w-7 h-7 rounded-lg bg-obsidian-950 hover:bg-emerald-500/20 border border-slate-700 text-sm flex items-center justify-center transition active:scale-95 cursor-pointer"
                    >
                      {emoji}
                    </button>
                  ))}

                  {room.watchSession && (
                    <button
                      type="button"
                      onClick={() => sendPauseRequest('')}
                      className="px-2.5 py-1.5 rounded-lg bg-obsidian-950 hover:bg-slate-800 border border-amber-400/40 text-amber-300 text-xs font-semibold cursor-pointer"
                    >
                      Pedir Pausa ⏸
                    </button>
                  )}

                  {!isFullscreen && (
                    <button
                      type="button"
                      onClick={() => setCinemaMode((v) => !v)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                        cinemaMode
                          ? 'bg-emerald-500/15 border-emerald-400 text-emerald-300'
                          : 'bg-obsidian-950 hover:bg-slate-800 border-slate-700 text-slate-300'
                      }`}
                    >
                      <Tv className="w-3.5 h-3.5" />
                      Modo Cinema
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void toggleFullscreen()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-200 text-xs font-semibold cursor-pointer"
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
                    className="px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-red-500/15 border border-slate-700 hover:border-red-400/40 text-slate-300 hover:text-red-300 text-xs font-semibold cursor-pointer"
                  >
                    Sair da Transmissão
                  </button>
                </div>
              </div>

              <p className="text-[11px] text-slate-500">
                Transmissão P2P direta em Full HD do navegador do Host (dica: clique duas vezes no vídeo para alternar Tela Cheia).
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
