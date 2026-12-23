import { memo, useEffect, useRef, useState } from 'react';
import {
  formatDuration,
  getMovieMinutes,
  type LokiMode,
  type MovieItem,
  type MovieWatcher,
  type WatchedEntry,
} from '@doomsday/shared';
import { Check, Eye, MessageSquare, Play, Star, Trash2, Vote } from 'lucide-react';
import { MoviePoster } from '../../components/posters/MoviePoster';

export interface MovieCardProps {
  movie: MovieItem;
  watchedEntry?: WatchedEntry;
  watchers: readonly MovieWatcher[];
  iSawBefore: boolean;
  seenCount: number;
  isLockedForMe: boolean;
  ratingAverage: number;
  ratingCount: number;
  reviewCount: number;
  isVotingOpen: boolean;
  myVote: boolean;
  isWinner: boolean;
  isTieHighlight: boolean;
  tallyCount: number;
  isHost: boolean;
  lokiMode: LokiMode;
  onToggleWatched: (movieId: string, watched: boolean) => void | Promise<void>;
  onToggleSeenBefore: (movieId: string, seen: boolean) => void | Promise<void>;
  onCastVote: (movieId: string) => void | Promise<void>;
  onRemoveVote: () => void | Promise<void>;
  onStartWatchSession: (movieId: string) => void | Promise<void>;
  onDeleteMovie: (movieId: string) => void | Promise<void>;
  onOpenReview: (movieId: string) => void;
}

export const MovieCard = memo(function MovieCard({
  movie,
  watchedEntry,
  watchers,
  iSawBefore,
  seenCount,
  isLockedForMe,
  ratingAverage,
  ratingCount,
  reviewCount,
  isVotingOpen,
  myVote,
  isWinner,
  isTieHighlight,
  tallyCount,
  isHost,
  lokiMode,
  onToggleWatched,
  onToggleSeenBefore,
  onCastVote,
  onRemoveVote,
  onStartWatchSession,
  onDeleteMovie,
  onOpenReview,
}: MovieCardProps) {
  const [pulseState, setPulseState] = useState<'watched' | 'seen' | null>(null);
  const pulseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current);
      }
    };
  }, []);

  const triggerPulse = (kind: 'watched' | 'seen') => {
    setPulseState(null);
    window.requestAnimationFrame(() => setPulseState(kind));
    if (pulseTimerRef.current !== null) {
      window.clearTimeout(pulseTimerRef.current);
    }
    pulseTimerRef.current = window.setTimeout(() => setPulseState(null), 280);
  };

  const isWatched = Boolean(watchedEntry);
  const duration = formatDuration(getMovieMinutes(movie, lokiMode));
  const visibleChips = watchers.slice(0, 6);
  const hiddenChipCount = Math.max(0, watchers.length - visibleChips.length);

  const handleToggleWatchedClick = () => {
    const nextWatched = !isWatched;
    triggerPulse('watched');
    void onToggleWatched(movie.id, nextWatched);
    // Marking as watched also counts the title in the current user's personal hours automatically
    if (nextWatched && !iSawBefore) {
      void onToggleSeenBefore(movie.id, true);
    }
  };

  const handleToggleSeenClick = () => {
    triggerPulse('seen');
    void onToggleSeenBefore(movie.id, !iSawBefore);
  };

  return (
    <article
      data-testid={`movie-card-${movie.id}`}
      className={`card-doom movie-card-cv rounded-2xl glass-panel border border-zinc-800/90 p-3.5 flex flex-col gap-3 ${
        pulseState === 'watched' ? 'card-pulse-watched' : ''
      }`}
    >
      <MoviePoster
        movie={movie}
        watchedEntry={watchedEntry}
        watchers={watchers}
        isWinner={isWinner}
        isTieCandidate={isTieHighlight}
      />

      <div className="flex-1 flex flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-display text-base sm:text-lg font-bold uppercase tracking-wide text-white leading-tight break-words">
            {movie.title}
          </h3>
          {isHost && movie.isCustom && (
            <button
              type="button"
              onClick={() => void onDeleteMovie(movie.id)}
              title="Remover filme bônus"
              aria-label={`Remover ${movie.title}`}
              className="p-1 rounded-lg text-zinc-400 hover:text-red-400 hover:bg-red-500/10 cursor-pointer shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
          <span className="font-semibold text-rose-300">{duration}</span>
          <span>•</span>
          <span>{movie.year}</span>
          {ratingCount > 0 && (
            <>
              <span>•</span>
              <span className="inline-flex items-center gap-1 text-yellow-300 font-bold">
                <Star className="w-3 h-3 fill-yellow-300" />
                {ratingAverage} ({ratingCount})
              </span>
            </>
          )}
          {tallyCount > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/35 text-rose-200 font-bold">
              {tallyCount} {tallyCount === 1 ? 'voto' : 'votos'}
            </span>
          )}
        </div>

        {movie.description && (
          <p className="text-xs text-zinc-400 line-clamp-2 leading-relaxed break-words">
            {movie.description}
          </p>
        )}

        {/* Who watched strip (shows all participants who marked seen/watched) */}
        {watchers.length > 0 && (
          <div
            data-testid={`watchers-list-${movie.id}`}
            className="flex flex-wrap items-center gap-1 pt-0.5"
          >
            <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mr-0.5">
              Visto:
            </span>
            {visibleChips.map((w) => (
              <span
                key={w.id}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-obsidian-950/90 border border-zinc-800 text-[10px] font-medium text-zinc-200 max-w-[110px]"
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: w.avatarColor }}
                />
                <span className="truncate">{w.nickname}</span>
              </span>
            ))}
            {hiddenChipCount > 0 && (
              <span
                className="px-1.5 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/35 text-[10px] font-bold text-rose-200"
                title={watchers.map((w) => w.nickname).join(', ')}
              >
                +{hiddenChipCount}
              </span>
            )}
          </div>
        )}

        {/* Personal "Já vi antes" pill + Host Watch Party button */}
        <div className="flex items-center justify-between gap-2 pt-1 mt-auto">
          <button
            type="button"
            data-testid={`seen-btn-${movie.id}`}
            onClick={handleToggleSeenClick}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border transition active:scale-95 cursor-pointer ${
              iSawBefore
                ? 'bg-sky-500/15 border-sky-400/40 text-sky-300'
                : 'bg-obsidian-950/70 border-zinc-800 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Eye className={`w-3 h-3 ${pulseState === 'seen' ? 'check-pop' : ''}`} />
            {iSawBefore ? 'Eu já vi' : 'Já vi antes'}
            {seenCount > 0 ? ` (${seenCount})` : ''}
          </button>

          {isHost && (
            <button
              type="button"
              onClick={() => void onStartWatchSession(movie.id)}
              title="Iniciar sessão Assistindo Agora"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-obsidian-950 hover:bg-rose-500/20 border border-zinc-700 hover:border-rose-500/45 text-[11px] font-semibold text-rose-200 transition active:scale-95 cursor-pointer"
            >
              <Play className="w-3 h-3" />
              Assistir
            </button>
          )}
        </div>
      </div>

      {/* Primary Action Buttons */}
      <div className="grid grid-cols-2 gap-2 pt-1 border-t border-zinc-800/80">
        <button
          type="button"
          data-testid={`watched-btn-${movie.id}`}
          disabled={isLockedForMe}
          onClick={handleToggleWatchedClick}
          className={`inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl text-xs font-bold transition active:scale-95 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
            isWatched
              ? 'bg-rose-500/20 border border-crimson-400/55 text-rose-100'
              : 'bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-700 text-zinc-200'
          }`}
        >
          <Check className={`w-3.5 h-3.5 ${pulseState === 'watched' ? 'check-pop' : ''}`} />
          {isWatched ? 'Assistido' : 'Marcar Visto'}
        </button>

        <button
          type="button"
          data-testid={`review-btn-${movie.id}`}
          onClick={() => onOpenReview(movie.id)}
          className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-700 text-zinc-200 text-xs font-semibold transition active:scale-95 cursor-pointer"
        >
          <MessageSquare className="w-3.5 h-3.5 text-yellow-300" />
          Avaliar {reviewCount > 0 ? `(${reviewCount})` : ''}
        </button>
      </div>

      {isVotingOpen && !isWatched && (
        <button
          type="button"
          data-testid={`vote-btn-${movie.id}`}
          onClick={() => void (myVote ? onRemoveVote() : onCastVote(movie.id))}
          className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold uppercase tracking-wider transition active:scale-95 cursor-pointer ${
            myVote
              ? 'bg-slate-200 text-obsidian-950'
              : 'bg-rose-600/20 hover:bg-rose-600 hover:text-white border border-rose-500/45 text-rose-200'
          }`}
        >
          <Vote className="w-3.5 h-3.5" />
          {myVote ? '✓ Meu Voto (Desfazer)' : 'Votar neste filme'}
        </button>
      )}
    </article>
  );
});
