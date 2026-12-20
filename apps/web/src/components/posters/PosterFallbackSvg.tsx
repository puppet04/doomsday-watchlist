import { memo } from 'react';
import type { MovieItem, PosterIcon } from '@doomsday/shared';

function PosterIconGraphic({ icon, accent }: { icon: PosterIcon | string; accent: string }) {
  const s = accent || '#e11d48';

  switch (icon) {
    case 'xmen':
      return (
        <svg viewBox="0 0 100 100" className="w-24 h-24 drop-shadow-lg" aria-hidden="true">
          <circle cx="50" cy="50" r="42" fill="none" stroke={s} strokeWidth="5" />
          <path d="M26 26 L74 74 M74 26 L26 74" stroke={s} strokeWidth="9" strokeLinecap="round" />
        </svg>
      );
    case 'xmen-time':
      return (
        <svg viewBox="0 0 100 100" className="w-24 h-24 drop-shadow-lg" aria-hidden="true">
          <circle cx="50" cy="50" r="42" fill="none" stroke={s} strokeWidth="3" strokeDasharray="8 5" />
          <circle cx="50" cy="50" r="30" fill="none" stroke={s} strokeWidth="4" />
          <path d="M32 32 L68 68 M68 32 L32 68" stroke={s} strokeWidth="7" strokeLinecap="round" />
        </svg>
      );
    case 'infinity':
      return (
        <svg viewBox="0 0 100 100" className="w-24 h-24 drop-shadow-lg" aria-hidden="true">
          <polygon points="50,10 82,35 70,84 30,84 18,35" fill="none" stroke={s} strokeWidth="4" />
          <circle cx="50" cy="46" r="8" fill="#fde047" />
          <circle cx="33" cy="36" r="5" fill="#38bdf8" />
          <circle cx="67" cy="36" r="5" fill="#e11d48" />
          <circle cx="36" cy="64" r="5" fill="#a855f7" />
          <circle cx="64" cy="64" r="5" fill="#2dd4bf" />
          <circle cx="50" cy="24" r="5" fill="#fb7185" />
        </svg>
      );
    case 'avengers':
      return (
        <svg viewBox="0 0 100 100" className="w-24 h-24 drop-shadow-lg" aria-hidden="true">
          <circle cx="50" cy="50" r="40" fill="none" stroke={s} strokeWidth="4" />
          <path
            d="M28 78 L52 16 L66 78 M36 58 L72 58"
            fill="none"
            stroke={s}
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'loki':
      return (
        <svg viewBox="0 0 100 100" className="w-24 h-24 drop-shadow-lg" aria-hidden="true">
          <path
            d="M22 65 C15 35, 35 18, 42 42 L50 56 L58 42 C65 18, 85 35, 78 65"
            fill="none"
            stroke={s}
            strokeWidth="5.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M18 76 Q50 56 82 76" fill="none" stroke={s} strokeWidth="3" opacity="0.7" />
          <circle cx="50" cy="70" r="5" fill={s} />
        </svg>
      );
    case 'rings':
      return (
        <svg viewBox="0 0 100 100" className="w-24 h-24 drop-shadow-lg" aria-hidden="true">
          <circle cx="50" cy="50" r="36" fill="none" stroke={s} strokeWidth="3" strokeDasharray="12 6" />
          <circle cx="50" cy="50" r="24" fill="none" stroke={s} strokeWidth="4.5" />
          <circle cx="50" cy="50" r="12" fill="none" stroke={s} strokeWidth="3" />
        </svg>
      );
    case 'spider':
      return (
        <svg viewBox="0 0 100 100" className="w-24 h-24 drop-shadow-lg" aria-hidden="true">
          <circle cx="50" cy="50" r="38" fill="none" stroke={s} strokeWidth="2.5" opacity="0.6" />
          <circle cx="50" cy="50" r="22" fill="none" stroke={s} strokeWidth="2.5" opacity="0.8" />
          <path d="M50 12 V88 M12 50 H88 M23 23 L77 77 M77 23 L23 77" stroke={s} strokeWidth="2.5" />
          <circle cx="50" cy="50" r="7" fill={s} />
        </svg>
      );
    case 'strange':
      return (
        <svg viewBox="0 0 100 100" className="w-24 h-24 drop-shadow-lg" aria-hidden="true">
          <circle cx="50" cy="50" r="38" fill="none" stroke={s} strokeWidth="3" />
          <polygon points="50,15 80,68 20,68" fill="none" stroke={s} strokeWidth="3" />
          <polygon points="50,85 80,32 20,32" fill="none" stroke={s} strokeWidth="3" />
          <circle cx="50" cy="50" r="8" fill={s} />
        </svg>
      );
    case 'wakanda':
      return (
        <svg viewBox="0 0 100 100" className="w-24 h-24 drop-shadow-lg" aria-hidden="true">
          <path
            d="M24 28 C24 62, 50 82, 50 82 C50 82, 76 62, 76 28"
            fill="none"
            stroke={s}
            strokeWidth="5"
            strokeLinecap="round"
          />
          <path d="M36 42 L44 58 M50 38 L50 62 M64 42 L56 58" stroke={s} strokeWidth="4.5" strokeLinecap="round" />
        </svg>
      );
    case 'dpw':
      return (
        <svg viewBox="0 0 100 100" className="w-24 h-24 drop-shadow-lg" aria-hidden="true">
          <path d="M22 22 L78 78 M78 22 L22 78" stroke="#ef4444" strokeWidth="6" strokeLinecap="round" />
          <path d="M36 18 L36 82 M50 14 L50 86 M64 18 L64 82" stroke={s} strokeWidth="4.5" strokeLinecap="round" />
        </svg>
      );
    case 'cap':
      return (
        <svg viewBox="0 0 100 100" className="w-24 h-24 drop-shadow-lg" aria-hidden="true">
          <circle cx="50" cy="50" r="40" fill="none" stroke={s} strokeWidth="6" />
          <circle cx="50" cy="50" r="27" fill="none" stroke="#e2e8f0" strokeWidth="5" />
          <polygon
            points="50,32 55,44 68,44 57,52 61,65 50,57 39,65 43,52 32,44 45,44"
            fill="#38bdf8"
          />
        </svg>
      );
    case 'thunderbolts':
      return (
        <svg viewBox="0 0 100 100" className="w-24 h-24 drop-shadow-lg" aria-hidden="true">
          <path d="M50 14 V86 M19 32 L81 68 M81 32 L19 68" stroke={s} strokeWidth="11" strokeLinecap="round" />
        </svg>
      );
    case 'f4':
      return (
        <svg viewBox="0 0 100 100" className="w-24 h-24 drop-shadow-lg" aria-hidden="true">
          <circle cx="50" cy="50" r="40" fill="none" stroke={s} strokeWidth="5" />
          <path
            d="M58 74 V26 L32 58 H68"
            fill="none"
            stroke={s}
            strokeWidth="8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 100 100" className="w-24 h-24 drop-shadow-lg" aria-hidden="true">
          <rect x="16" y="20" width="68" height="60" rx="8" fill="none" stroke={s} strokeWidth="4" />
          <polygon points="42,36 68,50 42,64" fill={s} />
        </svg>
      );
  }
}

export const PosterFallbackSvg = memo(function PosterFallbackSvg({
  movie,
}: {
  movie: MovieItem;
}) {
  const { from, via, to, accent } = movie.palette;
  return (
    <div
      className="w-full h-full flex flex-col justify-between p-4 select-none relative"
      style={{
        background: `linear-gradient(155deg, ${from} 0%, ${via} 45%, ${to} 100%)`,
      }}
    >
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: `radial-gradient(circle at 50% 38%, ${accent}28 0%, transparent 62%)`,
        }}
      />
      <div className="relative z-10 pt-7 flex items-center justify-center my-auto">
        <PosterIconGraphic icon={movie.icon} accent={accent} />
      </div>
      <div className="relative z-10 text-center space-y-0.5 pb-1">
        <div className="text-[10px] font-bold uppercase tracking-[0.25em] text-zinc-300/80">
          {movie.year}
        </div>
        <div className="font-display text-base sm:text-lg font-bold uppercase tracking-wide text-white leading-tight drop-shadow">
          {movie.shortTitle}
        </div>
      </div>
    </div>
  );
});
