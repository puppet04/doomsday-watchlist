import { useEffect, useRef } from 'react';
import {
  computeAverageRating,
  formatDuration,
  getMovieMinutes,
  type MovieItem,
} from '@doomsday/shared';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  MessageSquare,
  Play,
  Radio,
  Star,
  Vote,
} from 'lucide-react';
import { MoviePoster } from '../../components/posters/MoviePoster';
import { useRoom } from '../../store/RoomContext';

export function SlidesView({ movies }: { movies: MovieItem[] }) {
  const {
    room,
    me,
    slideIndex,
    setSlideIndex,
    setViewMode,
    followingSpotlight,
    setFollowingSpotlight,
    toggleWatched,
    castVote,
    removeVote,
    startWatchSession,
    updateSpotlight,
    setActiveReviewMovieId,
  } = useRoom();

  const safeIndex =
    movies.length === 0 ? 0 : Math.min(Math.max(0, slideIndex), movies.length - 1);
  const currentMovie = movies[safeIndex];
  const spotlightActiveRef = useRef(Boolean(room?.spotlight.active));
  spotlightActiveRef.current = Boolean(room?.spotlight.active);

  const goToIndex = (nextIdx: number) => {
    if (movies.length === 0) return;
    const clamped = (nextIdx + movies.length) % movies.length;
    setSlideIndex(clamped);
    const targetMovie = movies[clamped];
    if (me?.isHost && spotlightActiveRef.current && targetMovie) {
      void updateSpotlight(true, targetMovie.id);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase();
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"]')) {
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        goToIndex(safeIndex + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goToIndex(safeIndex - 1);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setViewMode('grid');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!room || !currentMovie) {
    return (
      <div className="rounded-2xl glass-panel border border-slate-800 p-8 text-center text-sm text-slate-400">
        Nenhum título encontrado para os filtros atuais.
      </div>
    );
  }

  const watchedEntry = room.watched[currentMovie.id];
  const isWatched = Boolean(watchedEntry);
  const isLockedForMe = room.settings.lockProgress && !me?.isHost;
  const reviews = room.reviews[currentMovie.id] ?? [];
  const rating = computeAverageRating(reviews);
  const duration = formatDuration(getMovieMinutes(currentMovie, room.lokiMode));
  const isWinner =
    room.voting.status === 'revealed' && room.voting.winnerMovieId === currentMovie.id;
  const myVote = room.voting.myVotedMovieId === currentMovie.id;

  return (
    <section
      aria-label="Modo Apresentação"
      className="rounded-3xl glass-panel border border-emerald-500/30 p-4 sm:p-7 shadow-2xl space-y-5"
    >
      {/* Top Slide Controls & Spotlight */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 text-xs text-slate-300">
          <span className="px-2.5 py-1 rounded-lg bg-obsidian-950 border border-slate-700 font-bold">
            Slide {safeIndex + 1} / {movies.length}
          </span>
          <span className="hidden sm:inline text-slate-500">
            Use ← / → para navegar • ESC para voltar à Grade
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {me?.isHost ? (
            <button
              type="button"
              onClick={() => {
                const nextActive = !spotlightActiveRef.current;
                spotlightActiveRef.current = nextActive;
                void updateSpotlight(nextActive, currentMovie.id);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                room.spotlight.active
                  ? 'bg-emerald-500 text-obsidian-950 pulse-doom'
                  : 'bg-obsidian-950 hover:bg-slate-800 border border-emerald-500/40 text-emerald-300'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              {room.spotlight.active
                ? '📡 Apresentando para a Sala (Parar)'
                : '📡 Apresentar para a Sala'}
            </button>
          ) : (
            <button
              type="button"
              aria-pressed={followingSpotlight}
              onClick={() => setFollowingSpotlight(!followingSpotlight)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                followingSpotlight
                  ? 'bg-emerald-500/20 border border-doom-400/50 text-doom-400'
                  : 'bg-obsidian-950 border border-slate-700 text-slate-300'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              {followingSpotlight ? 'Seguir o Host (Ativo)' : 'Navegar Livre'}
            </button>
          )}

          <button
            type="button"
            onClick={() => setViewMode('grid')}
            className="px-3 py-1.5 rounded-xl bg-obsidian-950 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-300 cursor-pointer"
          >
            Voltar à Grade
          </button>
        </div>
      </div>

      {/* Main Slide Content */}
      <div className="grid grid-cols-1 md:grid-cols-[260px_1fr] gap-6 items-center">
        <div className="max-w-[260px] mx-auto w-full">
          <MoviePoster
            movie={currentMovie}
            watchedEntry={watchedEntry}
            isWinner={isWinner}
          />
        </div>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-bold uppercase tracking-wider">
              {currentMovie.universe}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-obsidian-950 border border-slate-700 text-slate-300 font-semibold">
              {currentMovie.year} • {duration}
            </span>
            {rating.count > 0 && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-400/15 border border-amber-400/35 text-amber-300 font-bold">
                <Star className="w-3.5 h-3.5 fill-amber-300" />
                {rating.average} ({rating.count})
              </span>
            )}
          </div>

          <h2 className="font-display text-3xl sm:text-4xl font-bold uppercase tracking-wide text-white leading-tight">
            {currentMovie.title}
          </h2>

          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            {currentMovie.description || 'Pré-requisito oficial para Vingadores: Doomsday.'}
          </p>

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="button"
              data-testid={`watched-btn-${currentMovie.id}`}
              disabled={isLockedForMe}
              onClick={() => void toggleWatched(currentMovie.id, !isWatched)}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-45 ${
                isWatched
                  ? 'bg-emerald-500/20 border border-doom-400/50 text-doom-400'
                  : 'bg-obsidian-950 hover:bg-slate-800 border border-slate-700 text-white'
              }`}
            >
              <Check className="w-4 h-4" />
              {isWatched ? 'Assistido' : 'Marcar Assistido'}
            </button>

            <button
              type="button"
              data-testid={`review-btn-${currentMovie.id}`}
              onClick={() => setActiveReviewMovieId(currentMovie.id)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-obsidian-950 hover:bg-slate-800 border border-slate-700 text-white text-xs font-semibold transition cursor-pointer"
            >
              <MessageSquare className="w-4 h-4 text-amber-300" />
              Avaliar ({reviews.length})
            </button>

            {room.voting.status === 'open' && !isWatched && (
              <button
                type="button"
                data-testid={`vote-btn-${currentMovie.id}`}
                onClick={() =>
                  void (myVote ? removeVote() : castVote(currentMovie.id))
                }
                className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer ${
                  myVote
                    ? 'bg-amber-400 text-obsidian-950'
                    : 'bg-emerald-500 text-obsidian-950 hover:bg-doom-400'
                }`}
              >
                <Vote className="w-4 h-4" />
                {myVote ? '✓ Meu Voto' : 'Votar'}
              </button>
            )}

            {me?.isHost && (
              <button
                type="button"
                onClick={() => void startWatchSession(currentMovie.id)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-xs font-bold cursor-pointer"
              >
                <Play className="w-4 h-4" />
                Assistir Agora
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Prev / Dots / Next */}
      <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-800">
        <button
          type="button"
          onClick={() => goToIndex(safeIndex - 1)}
          aria-label="Anterior"
          className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-obsidian-950 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 cursor-pointer shrink-0"
        >
          <ChevronLeft className="w-4 h-4" />
          Anterior
        </button>

        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {movies.map((m, idx) => {
            const active = idx === safeIndex;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => goToIndex(idx)}
                aria-label={`Ir para slide ${idx + 1}: ${m.title}`}
                aria-current={active ? 'true' : undefined}
                className={`h-2.5 rounded-full transition cursor-pointer ${
                  active
                    ? 'w-7 bg-doom-400'
                    : 'w-2.5 bg-slate-700 hover:bg-slate-500'
                }`}
              />
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => goToIndex(safeIndex + 1)}
          aria-label="Próximo"
          className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-obsidian-950 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 cursor-pointer shrink-0"
        >
          Próximo
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </section>
  );
}
