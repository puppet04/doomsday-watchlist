import { memo, useEffect, useState } from 'react';
import type { MovieItem, MovieWatcher, WatchedEntry } from '@doomsday/shared';
import { PosterFallbackSvg } from './PosterFallbackSvg';

interface MoviePosterProps {
  movie: MovieItem;
  watchedEntry?: WatchedEntry;
  watchers?: readonly MovieWatcher[];
  isWinner?: boolean;
  isTieCandidate?: boolean;
  className?: string;
}

export const MoviePoster = memo(function MoviePoster({
  movie,
  watchedEntry,
  watchers = [],
  isWinner = false,
  isTieCandidate = false,
  className = '',
}: MoviePosterProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [movie.posterUrl, movie.id]);

  const showImg = Boolean(movie.posterUrl) && !imgFailed;
  const visibleWatchers = watchers.slice(0, 3);
  const overflowCount = Math.max(0, watchers.length - visibleWatchers.length);
  const allNamesTooltip = watchers.map((w) => w.nickname).join(', ');

  return (
    <div
      className={`poster-frame rounded-xl border border-white/10 bg-obsidian-950 select-none ${
        isTieCandidate ? 'ring-2 ring-crimson-400 pulse-doom' : ''
      } ${className}`}
    >
      {showImg ? (
        <img
          data-testid={`poster-img-${movie.id}`}
          src={movie.posterUrl!}
          alt={movie.title}
          width={500}
          height={750}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover object-center transition duration-300"
        />
      ) : (
        <PosterFallbackSvg movie={movie} />
      )}

      {/* Subtle gradient scrims for crisp overlay legibility */}
      <div className="absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/75 via-black/30 to-transparent pointer-events-none" />
      <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/80 via-black/30 to-transparent pointer-events-none" />

      {/* Order & Universe Badges */}
      <div className="absolute top-2.5 left-2.5 right-2.5 z-10 flex items-start justify-between gap-2 pointer-events-none">
        <span className="font-display text-2xl sm:text-3xl font-bold leading-none text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]">
          #{movie.order}
        </span>
        <span className="px-2 py-0.5 rounded-md bg-black/80 border border-white/15 text-[10px] font-bold uppercase tracking-wider text-zinc-200 max-w-[130px] truncate">
          {movie.universe}
        </span>
      </div>

      {/* Bottom duration / year pill when showing real TMDB poster */}
      {showImg && (
        <div className="absolute bottom-2.5 left-2.5 right-2.5 z-10 flex items-center justify-between gap-2 pointer-events-none">
          <span className="px-2 py-0.5 rounded bg-black/75 text-[10px] font-bold tracking-wider text-zinc-200">
            {movie.year}
          </span>
          {movie.isLoki && (
            <span className="px-2 py-0.5 rounded bg-rose-500/25 border border-crimson-400/50 text-[10px] font-bold uppercase text-rose-100">
              Série • 12 eps
            </span>
          )}
        </div>
      )}

      {/* Watched Stamp Overlay with all watchers */}
      {watchedEntry && (
        <div className="watched-scrim-in absolute inset-0 z-20 bg-obsidian-950/78 flex flex-col items-center justify-center p-3 text-center">
          <div className="stamp-pop px-3.5 py-1 rounded-lg bg-rose-600/25 border-2 border-crimson-400 text-rose-100 font-display text-lg font-bold tracking-[0.2em] uppercase -rotate-6 shadow-xl">
            ✓ ASSISTIDO
          </div>

          {watchers.length > 0 ? (
            <div
              className="mt-2.5 flex flex-wrap items-center justify-center gap-1 max-w-full"
              title={allNamesTooltip}
            >
              {visibleWatchers.map((w) => (
                <span
                  key={w.id}
                  className="inline-flex items-center gap-1 text-[10px] font-medium text-zinc-100 bg-black/80 border border-white/10 px-2 py-0.5 rounded-full max-w-[115px]"
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: w.avatarColor }}
                  />
                  <span className="truncate">{w.nickname}</span>
                </span>
              ))}
              {overflowCount > 0 && (
                <span
                  className="text-[10px] font-bold text-rose-200 bg-black/85 border border-rose-500/40 px-2 py-0.5 rounded-full"
                  title={allNamesTooltip}
                >
                  +{overflowCount}
                </span>
              )}
            </div>
          ) : (
            <span className="mt-2 text-[11px] font-medium text-zinc-200 bg-black/75 px-2.5 py-0.5 rounded-full max-w-full truncate">
              por {watchedEntry.byName}
            </span>
          )}
        </div>
      )}

      {/* Voting Winner Badge */}
      {!watchedEntry && isWinner && (
        <div className="absolute top-12 left-3 right-3 z-20 flex justify-center pointer-events-none">
          <span className="pulse-doom px-2.5 py-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold uppercase tracking-wider shadow-lg">
            ★ VENCEDOR DA RODADA
          </span>
        </div>
      )}
    </div>
  );
});
