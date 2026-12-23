import { memo, useMemo } from 'react';
import {
  computeMarathonStats,
  computeParticipantWatchStats,
} from '@doomsday/shared';
import { Users } from 'lucide-react';
import { useRoom } from '../../store/RoomContext';

export const ProgressDashboard = memo(function ProgressDashboard({
  selectedWatcherId = null,
  onSelectWatcher,
}: {
  selectedWatcherId?: string | null;
  onSelectWatcher?: (participantId: string | null) => void;
}) {
  const { room, me } = useRoom();

  const movies = room?.movies;
  const participants = room?.participants;
  const watched = room?.watched;
  const seenBefore = room?.seenBefore;
  const lokiMode = room?.lokiMode;
  const lokiEpisodes = room?.lokiEpisodes;
  const myId = me?.id;

  const summary = useMemo(() => {
    if (!movies || !participants || !watched || !seenBefore || !lokiMode || !lokiEpisodes) {
      return null;
    }
    const groupStats = computeMarathonStats(
      movies,
      watched,
      lokiMode,
      lokiEpisodes
    );
    const participantStats = computeParticipantWatchStats(
      movies,
      participants,
      watched,
      seenBefore,
      lokiMode
    );
    const myStats = myId
      ? participantStats.find((p) => p.participantId === myId) ?? null
      : null;
    return { groupStats, participantStats, myStats };
  }, [movies, participants, watched, seenBefore, lokiMode, lokiEpisodes, myId]);

  if (!room || !summary) return null;
  const { groupStats, participantStats, myStats } = summary;

  const personalWatchedCount = myStats?.watchedCount ?? groupStats.watchedCount;
  const personalTotalCount = myStats?.totalCount ?? groupStats.totalCount;
  const personalWatchedDuration = myStats?.watchedDuration ?? groupStats.watchedDuration;
  const personalRemainingDuration = myStats?.remainingDuration ?? groupStats.remainingDuration;
  const personalPercent = myStats?.percent ?? groupStats.percent;

  return (
    <section aria-label="Progresso da Watchlist" className="mb-6 space-y-3">
      {/* Personal & catalog KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl glass-panel border border-zinc-800/80 p-3.5 sm:p-4">
          <div className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold">
            Você Assistiu
          </div>
          <div className="font-display text-2xl sm:text-3xl font-bold text-white mt-1 tabular-nums">
            {personalWatchedCount}{' '}
            <span className="text-base font-normal text-zinc-400">/ {personalTotalCount}</span>
          </div>
          <div className="text-[11px] text-zinc-500 mt-0.5 tabular-nums">
            Grupo: {groupStats.watchedCount} / {groupStats.totalCount}
          </div>
        </div>

        <div className="rounded-2xl glass-panel border border-zinc-800/80 p-3.5 sm:p-4">
          <div className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold">
            Suas Horas
          </div>
          <div className="font-display text-2xl sm:text-3xl font-bold text-crimson-400 mt-1 tabular-nums">
            {personalWatchedDuration}
          </div>
          <div className="text-[11px] text-zinc-500 mt-0.5 tabular-nums">
            {personalPercent}% do catálogo
          </div>
        </div>

        <div className="rounded-2xl glass-panel border border-zinc-800/80 p-3.5 sm:p-4">
          <div className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold">
            Duração do Catálogo
          </div>
          <div className="font-display text-2xl sm:text-3xl font-bold text-white mt-1 tabular-nums">
            {groupStats.totalDuration}
          </div>
          <div className="text-[11px] text-zinc-500 mt-0.5">
            {groupStats.totalCount} {groupStats.totalCount === 1 ? 'produção' : 'produções'}
          </div>
        </div>

        <div className="rounded-2xl glass-panel border border-zinc-800/80 p-3.5 sm:p-4">
          <div className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold">
            Restante pra Você
          </div>
          <div className="font-display text-2xl sm:text-3xl font-bold text-zinc-200 mt-1 tabular-nums">
            {personalRemainingDuration}
          </div>
          <div className="text-[11px] text-zinc-500 mt-0.5 tabular-nums">
            Grupo viu {groupStats.watchedDuration}
          </div>
        </div>
      </div>

      {/* ARIA Group Progressbar + Personal Summary */}
      <div className="rounded-2xl glass-panel border border-rose-500/25 p-3.5 sm:p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-zinc-200">
            Progresso do Grupo:{' '}
            <strong className="text-crimson-400 tabular-nums">{groupStats.percent}%</strong>
          </span>
          <span className="px-2.5 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/35 text-rose-200 text-[11px] font-medium tabular-nums">
            Seu progresso: {personalPercent}% ({personalWatchedDuration})
          </span>
        </div>

        <div
          role="progressbar"
          aria-label="Progresso do Grupo"
          aria-valuenow={groupStats.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="w-full h-3 rounded-full bg-obsidian-950 border border-zinc-800 overflow-hidden"
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-crimson-600 via-rose-500 to-rose-300 transition-[width] duration-300 ease-out"
            style={{ width: `${groupStats.percent}%` }}
          />
        </div>

        {/* Compact per-person watch hours strip */}
        {participantStats.length > 0 && (
          <div className="pt-2 border-t border-zinc-800/80 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                <Users className="w-3.5 h-3.5 text-rose-400" />
                Horas da Galera
              </span>
              <span className="text-[10px] text-zinc-500">
                Clique em alguém para filtrar os vistos
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2">
              {participantStats.map((p) => {
                const isMe = p.participantId === me?.id;
                const isSelected = selectedWatcherId === p.participantId;
                return (
                  <button
                    key={p.participantId}
                    type="button"
                    data-testid={`watcher-stat-${p.participantId}`}
                    onClick={() =>
                      onSelectWatcher?.(isSelected ? null : p.participantId)
                    }
                    className={`w-full text-left px-2.5 py-2 rounded-xl border transition active:scale-[0.98] cursor-pointer space-y-1.5 ${
                      isSelected
                        ? 'bg-rose-500/20 border-crimson-400/70'
                        : isMe
                          ? 'bg-obsidian-950/90 border-rose-500/35 hover:border-crimson-400/60'
                          : 'bg-obsidian-950/70 border-zinc-800 hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5 min-w-0">
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0 ring-1 ring-white/20"
                          style={{ backgroundColor: p.avatarColor }}
                        />
                        <span className="text-[11px] font-semibold text-white truncate">
                          {p.nickname}
                          {isMe ? ' (Você)' : ''}
                          {p.isHost ? ' ♛' : ''}
                        </span>
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-1 text-[10px] tabular-nums">
                      <span className="font-bold text-rose-300">{p.watchedDuration}</span>
                      <span className="text-zinc-400">
                        {p.watchedCount}/{p.totalCount}
                      </span>
                    </div>
                    <div className="w-full h-1 rounded-full bg-zinc-900 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-crimson-600 to-rose-400 transition-[width] duration-300"
                        style={{ width: `${p.percent}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
});
