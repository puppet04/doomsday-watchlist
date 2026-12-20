import { memo } from 'react';
import {
  computeAverageRating,
  formatDuration,
  getMovieMinutes,
  type MovieItem,
} from '@doomsday/shared';
import { Check, Eye, MessageSquare, Play, Star, Trash2, Vote } from 'lucide-react';
import { MoviePoster } from '../../components/posters/MoviePoster';
import { useRoom } from '../../store/RoomContext';

export const MovieCard = memo(function MovieCard({ movie }: { movie: MovieItem }) {
  const {
    room,
    me,
    tiebreakAnimation,
    toggleWatched,
    toggleSeenBefore,
    castVote,
    removeVote,
    startWatchSession,
    deleteMovie,
    setActiveReviewMovieId,
  } = useRoom();

  if (!room) return null;

  const watchedEntry = room.watched[movie.id];
  const isWatched = Boolean(watchedEntry);
  const isLockedForMe = room.settings.lockProgress && !me?.isHost;

  const seenList = room.seenBefore[movie.id] ?? [];
  const iSawBefore = me ? seenList.includes(me.id) : false;

  const reviews = room.reviews[movie.id] ?? [];
  const rating = computeAverageRating(reviews);

  const voting = room.voting;
  const isVotingOpen = voting.status === 'open';
  const myVote = voting.myVotedMovieId === movie.id;
  const isWinner =
    voting.status === 'revealed' && voting.winnerMovieId === movie.id;
  const isTieHighlight =
    tiebreakAnimation?.activeMovieId === movie.id;

  const tally =
    !voting.blind || voting.status === 'revealed'
      ? voting.tallies?.find((t) => t.movieId === movie.id)
      : undefined;

  const duration = formatDuration(getMovieMinutes(movie, room.lokiMode));

  return (
    <article
      data-testid={`movie-card-${movie.id}`}
      className="card-doom movie-card-cv rounded-2xl glass-panel border border-zinc-800/90 p-3.5 flex flex-col gap-3"
    >
      <MoviePoster
        movie={movie}
        watchedEntry={watchedEntry}
        isWinner={isWinner}
        isTieCandidate={isTieHighlight}
      />

      <div className="flex-1 flex flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-display text-base sm:text-lg font-bold uppercase tracking-wide text-white leading-tight break-words">
            {movie.title}
          </h3>
          {me?.isHost && movie.isCustom && (
            <button
              type="button"
              onClick={() => void deleteMovie(movie.id)}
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
          {rating.count > 0 && (
            <>
              <span>•</span>
              <span className="inline-flex items-center gap-1 text-yellow-300 font-bold">
                <Star className="w-3 h-3 fill-yellow-300" />
                {rating.average} ({rating.count})
              </span>
            </>
          )}
          {tally && tally.count > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/35 text-rose-200 font-bold">
              {tally.count} {tally.count === 1 ? 'voto' : 'votos'}
            </span>
          )}
        </div>

        {movie.description && (
          <p className="text-xs text-zinc-400 line-clamp-2 leading-relaxed break-words">
            {movie.description}
          </p>
        )}

        {/* Personal "Já vi antes" pill */}
        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={() => void toggleSeenBefore(movie.id, !iSawBefore)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border transition cursor-pointer ${
              iSawBefore
                ? 'bg-sky-500/15 border-sky-400/40 text-sky-300'
                : 'bg-obsidian-950/70 border-zinc-800 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Eye className="w-3 h-3" />
            Já vi antes {seenList.length > 0 ? `(${seenList.length})` : ''}
          </button>

          {me?.isHost && (
            <button
              type="button"
              onClick={() => void startWatchSession(movie.id)}
              title="Iniciar sessão Assistindo Agora"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-obsidian-950 hover:bg-rose-500/20 border border-zinc-700 hover:border-rose-500/45 text-[11px] font-semibold text-rose-200 transition cursor-pointer"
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
          onClick={() => void toggleWatched(movie.id, !isWatched)}
          className={`inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
            isWatched
              ? 'bg-rose-500/20 border border-crimson-400/55 text-rose-100'
              : 'bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-700 text-zinc-200'
          }`}
        >
          <Check className="w-3.5 h-3.5" />
          {isWatched ? 'Assistido' : 'Marcar Visto'}
        </button>

        <button
          type="button"
          data-testid={`review-btn-${movie.id}`}
          onClick={() => setActiveReviewMovieId(movie.id)}
          className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-700 text-zinc-200 text-xs font-semibold transition cursor-pointer"
        >
          <MessageSquare className="w-3.5 h-3.5 text-yellow-300" />
          Avaliar {reviews.length > 0 ? `(${reviews.length})` : ''}
        </button>
      </div>

      {isVotingOpen && !isWatched && (
        <button
          type="button"
          data-testid={`vote-btn-${movie.id}`}
          onClick={() => void (myVote ? removeVote() : castVote(movie.id))}
          className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer ${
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
