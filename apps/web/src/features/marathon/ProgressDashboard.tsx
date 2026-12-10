import { computeMarathonStats, computePacing } from '@doomsday/shared';
import { useRoom } from '../../store/RoomContext';

export function ProgressDashboard() {
  const { room } = useRoom();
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

  return (
    <section aria-label="Progresso da Maratona" className="mb-6 space-y-3">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl glass-panel border border-slate-800 p-4">
          <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
            Títulos Assistidos
          </div>
          <div className="font-display text-2xl sm:text-3xl font-bold text-white mt-1">
            {stats.watchedCount}{' '}
            <span className="text-base font-normal text-slate-400">/ {stats.totalCount}</span>
          </div>
        </div>

        <div className="rounded-2xl glass-panel border border-slate-800 p-4">
          <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
            Tempo Assistido
          </div>
          <div className="font-display text-2xl sm:text-3xl font-bold text-doom-400 mt-1">
            {stats.watchedDuration}
          </div>
        </div>

        <div className="rounded-2xl glass-panel border border-slate-800 p-4">
          <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
            Duração Total
          </div>
          <div className="font-display text-2xl sm:text-3xl font-bold text-white mt-1">
            {stats.totalDuration}
          </div>
        </div>

        <div className="rounded-2xl glass-panel border border-slate-800 p-4">
          <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
            Tempo Restante
          </div>
          <div className="font-display text-2xl sm:text-3xl font-bold text-amber-300 mt-1">
            {stats.remainingDuration}
          </div>
        </div>
      </div>

      {/* ARIA Progressbar + Pacing summary */}
      <div className="rounded-2xl glass-panel border border-emerald-500/20 p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-200">
            Progresso Geral: <strong className="text-doom-400">{stats.percent}%</strong>
          </span>
          <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px] font-medium">
            {pacing.summary}
          </span>
        </div>

        <div
          role="progressbar"
          aria-label="Progresso da Maratona Doomsday"
          aria-valuenow={stats.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="w-full h-3 rounded-full bg-obsidian-950 border border-slate-800 overflow-hidden"
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-emerald-600 via-emerald-500 to-doom-400 transition-all duration-500"
            style={{ width: `${stats.percent}%` }}
          />
        </div>
      </div>
    </section>
  );
}
