import { memo, useMemo } from 'react';
import { formatDuration, getMovieMinutes } from '@doomsday/shared';
import { Film, Plus } from 'lucide-react';
import { useRoom } from '../../store/RoomContext';

export const HeroSection = memo(function HeroSection({
  onOpenAddMovie,
}: {
  onOpenAddMovie: () => void;
}) {
  const { room } = useRoom();

  const totalDuration = useMemo(() => {
    if (!room) return '0h 00min';
    const totalMinutes = room.movies.reduce(
      (sum, m) => sum + getMovieMinutes(m, room.lokiMode),
      0
    );
    return formatDuration(totalMinutes);
  }, [room]);

  if (!room) return null;

  return (
    <section className="mb-6 rounded-3xl glass-panel border border-rose-500/30 p-5 sm:p-8 relative overflow-hidden">
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 92% 12%, rgba(225, 29, 72, 0.2), transparent 48%), radial-gradient(circle at 6% 88%, rgba(159, 18, 57, 0.14), transparent 42%)',
        }}
      />

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5 relative z-10">
        <div className="space-y-2.5 max-w-2xl">
          <div className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 px-3 py-1 rounded-full bg-rose-500/15 border border-rose-500/40 text-rose-200 text-[10px] sm:text-[11px] font-bold uppercase tracking-wider sm:tracking-widest">
            <span>Watchlist Colaborativa</span>
            <span aria-hidden="true">•</span>
            <span>Sem Prazo</span>
          </div>

          <h1 className="font-display text-3xl sm:text-5xl font-bold uppercase tracking-wide text-white leading-none break-words">
            {room.settings.title}
          </h1>

          <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
            Organize filmes e séries para assistir em call com a galera — acompanhe as horas
            assistidas de cada um e adicione qualquer título.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-2.5 shrink-0">
          <div className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-obsidian-950/90 border border-rose-500/30 text-xs text-zinc-200 font-semibold tabular-nums">
            <Film className="w-3.5 h-3.5 text-rose-400 shrink-0" />
            <span>{room.movies.length} produções</span>
            <span className="text-zinc-600">•</span>
            <span className="text-rose-200">{totalDuration}</span>
          </div>

          <button
            type="button"
            data-testid="hero-add-movie-btn"
            onClick={onOpenAddMovie}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-rose-600 hover:bg-crimson-400 active:scale-95 text-white font-display text-base font-bold uppercase tracking-wider shadow-lg shadow-rose-950/60 transition cursor-pointer"
          >
            <Plus className="w-4 h-4 stroke-[2.75]" />
            Adicionar Filme / Série
          </button>
        </div>
      </div>
    </section>
  );
});
