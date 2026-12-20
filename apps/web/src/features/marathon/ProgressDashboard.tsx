import { memo, useMemo } from 'react';
import { computeMarathonStats, computePacing } from '@doomsday/shared';
import { useRoom } from '../../store/RoomContext';

export const ProgressDashboard = memo(function ProgressDashboard() {
  const { room } = useRoom();

  const summary = useMemo(() => {
    if (!room) return null;
    const stats = computeMarathonStats(
      room.movies,
      room.watched,
      room.lokiMode,
      room.lokiEpisodes
    );
    const pacing = computePacing(
      stats.remainingCount,
      stats.remainingMinutes,
      room.settings.targetDate
    );
    return { stats, pacing };
  }, [room]);

  if (!room || !summary) return null;
  const { stats, pacing } = summary;

  return (
    <section aria-label="Progresso da Maratona" className="mb-6 space-y-3">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl glass-panel border border-zinc-800/80 p-4">
          <div className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold">
            Títulos Assistidos
          </div>
          <div className="font-display text-2xl sm:text-3xl font-bold text-white mt-1 tabular-nums">
            {stats.watchedCount}{' '}
            <span className="text-base font-normal text-zinc-400">/ {stats.totalCount}</span>
          </div>
        </div>

        <div className="rounded-2xl glass-panel border border-zinc-800/80 p-4">
          <div className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold">
            Tempo Assistido
          </div>
          <div className="font-display text-2xl sm:text-3xl font-bold text-crimson-400 mt-1 tabular-nums">
            {stats.watchedDuration}
          </div>
        </div>

        <div className="rounded-2xl glass-panel border border-zinc-800/80 p-4">
          <div className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold">
            Duração Total
          </div>
          <div className="font-display text-2xl sm:text-3xl font-bold text-white mt-1 tabular-nums">
            {stats.totalDuration}
          </div>
        </div>

        <div className="rounded-2xl glass-panel border border-zinc-800/80 p-4">
          <div className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold">
            Tempo Restante
          </div>
          <div className="font-display text-2xl sm:text-3xl font-bold text-zinc-200 mt-1 tabular-nums">
            {stats.remainingDuration}
          </div>
        </div>
      </div>

      {/* ARIA Progressbar + Pacing summary */}
      <div className="rounded-2xl glass-panel border border-rose-500/25 p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-zinc-200">
            Progresso Geral: <strong className="text-crimson-400">{stats.percent}%</strong>
          </span>
          <span className="px-2.5 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/35 text-rose-200 text-[11px] font-medium">
            {pacing.summary}
          </span>
        </div>

        <div
          role="progressbar"
          aria-label="Progresso da Maratona Secret Wars"
          aria-valuenow={stats.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="w-full h-3 rounded-full bg-obsidian-950 border border-zinc-800 overflow-hidden"
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-crimson-600 via-rose-500 to-rose-300 transition-all duration-500"
            style={{ width: `${stats.percent}%` }}
          />
        </div>
      </div>
    </section>
  );
});
