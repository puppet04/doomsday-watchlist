import { memo, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Hand,
  MonitorPlay,
  Pause,
  Play,
  Popcorn,
  Timer,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { computePlaybackPositionSec, formatTimestampSec } from '@doomsday/shared';
import { usePageVisible } from '../../hooks/usePageVisible';
import { useRoom } from '../../store/RoomContext';

let sharedAudioCtx: AudioContext | null = null;

function getSharedAudioContext(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function playSyncChime(frequency = 660, durationSec = 0.12): void {
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationSec);
  } catch {
    // ignore audio errors
  }
}

export const WatchPartyBar = memo(function WatchPartyBar({
  hostPanelExpanded = false,
}: {
  hostPanelExpanded?: boolean;
} = {}) {
  const {
    room,
    me,
    isSoloMode,
    streamState,
    isBroadcasting,
    setStreamSetupOpen,
    joinScreenShare,
    clockOffsetMs,
    pauseRequestNotice,
    dismissPauseRequest,
    setWatchReady,
    startWatchCountdown,
    controlWatchPlayback,
    finishWatchSession,
    sendPauseRequest,
  } = useRoom();

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [pauseReasonInput, setPauseReasonInput] = useState('');
  const [chimeEnabled, setChimeEnabled] = useState(true);
  const lastBeepSecRef = useRef<number | null>(null);
  const pageVisible = usePageVisible();

  const ws = room?.watchSession ?? null;
  const wsStatus = ws?.status ?? null;

  useEffect(() => {
    if (!wsStatus || wsStatus === 'lobby' || wsStatus === 'paused' || !pageVisible) return;
    setNowMs(Date.now());
    const intervalMs = wsStatus === 'counting_down' ? 200 : 1_000;
    const timer = window.setInterval(() => setNowMs(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [wsStatus, pageVisible]);

  const serverNow = nowMs + clockOffsetMs;
  const countdownRemaining =
    ws?.status === 'counting_down' && ws.countdownTargetMs
      ? Math.max(0, Math.ceil((ws.countdownTargetMs - serverNow) / 1000))
      : 0;

  useEffect(() => {
    if (ws?.status !== 'counting_down') {
      lastBeepSecRef.current = null;
      return;
    }
    if (chimeEnabled && lastBeepSecRef.current !== countdownRemaining) {
      lastBeepSecRef.current = countdownRemaining;
      playSyncChime(countdownRemaining === 0 ? 880 : 520, countdownRemaining === 0 ? 0.25 : 0.1);
    }
  }, [chimeEnabled, countdownRemaining, ws?.status]);

  if (!room || !ws) return null;

  const anotherHostStreaming = Boolean(
    streamState?.active && streamState.hostParticipantId && streamState.hostParticipantId !== me?.id
  );
  const movie = room.movies.find((m) => m.id === ws.movieId);
  const onlineCount = Math.max(
    1,
    room.participants.filter((p) => p.online !== false).length
  );
  const isReady = me ? ws.readyParticipantIds.includes(me.id) : false;

  const effectiveStatus =
    ws.status === 'counting_down' &&
    ws.countdownTargetMs &&
    serverNow >= ws.countdownTargetMs
      ? 'playing'
      : ws.status;

  const playbackPos = computePlaybackPositionSec(
    {
      status: effectiveStatus,
      anchorPositionSec: ws.anchorPositionSec,
      anchorServerMs: ws.anchorServerMs,
    },
    serverNow
  );

  return (
    <>
      {/* Fullscreen synced 3-2-1 PLAY countdown overlay */}
      {ws.status === 'counting_down' && ws.countdownTargetMs && serverNow < ws.countdownTargetMs + 900 && (
        <div
          role="status"
          aria-live="assertive"
          className="fixed inset-0 z-[65] bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center p-4 text-center pointer-events-none"
        >
          <div className="text-xs font-bold uppercase tracking-[0.3em] text-rose-300 mb-3">
            Sincronizando Play no Player
          </div>
          <div className="font-display text-7xl sm:text-9xl font-bold text-white drop-shadow-[0_0_30px_rgba(255,46,76,0.65)]">
            {countdownRemaining > 0 ? countdownRemaining : 'PLAY!'}
          </div>
          <div className="text-sm text-zinc-300 mt-3">{movie?.title}</div>
        </div>
      )}

      <section
        aria-label="Assistindo Agora"
        className="mb-5 rounded-2xl bg-gradient-to-r from-obsidian-800 via-rose-950/60 to-obsidian-800 border border-crimson-400/50 p-4 sm:p-5 shadow-2xl space-y-3"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-rose-500/20 border border-crimson-400/55 flex items-center justify-center text-rose-200 shrink-0 pulse-doom">
              <Popcorn className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-widest text-rose-300">
                  Assistindo Agora
                </span>
                <span className="px-2 py-0.5 rounded-full bg-obsidian-950 border border-zinc-700 text-[10px] font-bold uppercase text-zinc-300">
                  {effectiveStatus === 'playing'
                    ? 'Em Reprodução'
                    : effectiveStatus === 'paused'
                      ? 'Pausado'
                      : effectiveStatus === 'counting_down'
                        ? 'Contagem Regressiva'
                        : 'Sala de Espera'}
                </span>
              </div>
              <h2 className="font-display text-xl sm:text-2xl font-bold uppercase text-white">
                {movie ? `#${movie.order} ${movie.title}` : ws.movieId}
              </h2>
              <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-300 mt-1">
                <span className="inline-flex items-center gap-1 font-mono font-bold text-rose-200">
                  <Timer className="w-3.5 h-3.5" />
                  {formatTimestampSec(playbackPos)}
                </span>
                <span>
                  🍿 <strong>{ws.readyParticipantIds.length}</strong> / {onlineCount} prontos
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void setWatchReady(!isReady)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer ${
                isReady
                  ? 'bg-rose-600 text-white'
                  : 'bg-obsidian-950 hover:bg-obsidian-700 border border-rose-500/45 text-rose-200'
              }`}
            >
              🍿 {isReady ? 'Estou Pronto!' : 'Tô pronto!'}
            </button>

            <button
              type="button"
              onClick={() => setChimeEnabled((v) => !v)}
              title="Som na contagem 3-2-1"
              className="p-2 rounded-xl bg-obsidian-950 border border-zinc-700 text-zinc-300 hover:text-white cursor-pointer"
            >
              {chimeEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>

            {me?.isHost && (
              <>
                {!isSoloMode && !isBroadcasting && (!hostPanelExpanded || anotherHostStreaming) && (
                  <button
                    type="button"
                    onClick={() =>
                      anotherHostStreaming ? joinScreenShare() : setStreamSetupOpen(true)
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-obsidian-950 hover:bg-obsidian-700 border border-rose-500/45 text-rose-200 text-xs font-semibold transition cursor-pointer"
                  >
                    <MonitorPlay className="w-3.5 h-3.5" />
                    {anotherHostStreaming ? 'Assistir Transmissão Ao Vivo' : 'Transmitir Tela'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void startWatchCountdown(3)}
                  className="px-3.5 py-2 rounded-xl bg-slate-200 hover:bg-white text-obsidian-950 text-xs font-bold uppercase tracking-wider transition cursor-pointer"
                >
                  3, 2, 1, PLAY!
                </button>
                {effectiveStatus === 'playing' ? (
                  <button
                    type="button"
                    onClick={() =>
                      void controlWatchPlayback({
                        action: 'pause',
                        positionSec: playbackPos,
                      })
                    }
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-700 text-zinc-200 text-xs font-semibold cursor-pointer"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    Pausar
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      void controlWatchPlayback({
                        action: 'play',
                        positionSec: playbackPos,
                      })
                    }
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/45 text-rose-100 text-xs font-semibold cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Play
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    void finishWatchSession({ markWatched: true, promptReviews: true })
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-crimson-400 text-white text-xs font-bold uppercase tracking-wider transition cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Finalizar → Marcar Assistido & Avaliar
                </button>
              </>
            )}
          </div>
        </div>

        {/* Pause notices (XSS-safe plain text) & Guest polite pause request */}
        {(ws.pauseReason || pauseRequestNotice) && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-sky-500/15 border border-sky-400/40 text-xs text-sky-100">
            <div className="space-y-0.5 break-all">
              {ws.pauseReason && (
                <div>
                  ⏸ Pausado por <strong>{ws.pausedByName ?? 'Host'}</strong>: {ws.pauseReason}
                </div>
              )}
              {pauseRequestNotice && (
                <div>
                  ✋ <strong>{pauseRequestNotice.byName}</strong> pediu pausa
                  {pauseRequestNotice.reason ? `: ${pauseRequestNotice.reason}` : '.'}
                </div>
              )}
            </div>
            {pauseRequestNotice && (
              <button
                type="button"
                onClick={dismissPauseRequest}
                className="text-[11px] underline text-sky-200 cursor-pointer"
              >
                Dispensar
              </button>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
          <input
            type="text"
            maxLength={120}
            value={pauseReasonInput}
            onChange={(e) => setPauseReasonInput(e.target.value)}
            placeholder="Motivo rápido da pausa (opcional, ex: pegar água)"
            className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg bg-obsidian-950 border border-zinc-700 text-xs text-white focus:border-crimson-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => {
              sendPauseRequest(pauseReasonInput);
              setPauseReasonInput('');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-600 text-zinc-200 text-xs font-semibold transition cursor-pointer"
          >
            <Hand className="w-3.5 h-3.5" />
            Pedir Pausa ⏸
          </button>
        </div>
      </section>
    </>
  );
});
