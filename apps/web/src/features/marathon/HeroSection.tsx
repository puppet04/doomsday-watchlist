import { memo, useEffect, useState } from 'react';
import { computeCountdown } from '@doomsday/shared';
import { useRoom } from '../../store/RoomContext';

const CountdownClock = memo(function CountdownClock({
  targetDate,
}: {
  targetDate: string;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  const countdown = computeCountdown(targetDate, nowMs);

  if (countdown.isReleased) {
    return (
      <div className="px-4 py-3 rounded-2xl bg-rose-500/20 border border-crimson-400/50 text-center">
        <div className="font-display text-xl sm:text-2xl font-bold uppercase text-rose-100">
          Secret Wars Chegou!
        </div>
        <div className="text-xs text-rose-200 mt-0.5">
          A estreia já foi lançada — hora de maratonar!
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-4 gap-1.5 sm:gap-2.5 text-center">
      {[
        { label: 'Dias', value: String(countdown.days).padStart(2, '0') },
        { label: 'Horas', value: String(countdown.hours).padStart(2, '0') },
        { label: 'Min', value: String(countdown.minutes).padStart(2, '0') },
        { label: 'Seg', value: String(countdown.seconds).padStart(2, '0') },
      ].map((tile) => (
        <div
          key={tile.label}
          className="min-w-0 px-2 sm:px-3.5 py-2 sm:py-2.5 rounded-xl bg-obsidian-950/90 border border-rose-500/30"
        >
          <div className="font-display text-xl sm:text-3xl font-bold text-white leading-none tabular-nums">
            {tile.value}
          </div>
          <div className="text-[10px] sm:text-[11px] uppercase tracking-wider text-rose-300 font-semibold mt-1">
            {tile.label}
          </div>
        </div>
      ))}
    </div>
  );
});

export const HeroSection = memo(function HeroSection() {
  const { room } = useRoom();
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

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 relative z-10">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 px-3 py-1 rounded-full bg-rose-500/15 border border-rose-500/40 text-rose-200 text-[10px] sm:text-[11px] font-bold uppercase tracking-wider sm:tracking-widest">
            <span>Secret Wars Countdown</span>
            <span aria-hidden="true">•</span>
            <span>Rumo a Battleworld</span>
          </div>

          <h1 className="font-display text-3xl sm:text-5xl font-bold uppercase tracking-wide text-white leading-none">
            {room.settings.title}
          </h1>

          <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
            Lista curada dos pré-requisitos essenciais do MCU e Multiverso para assistir junto em call até a estreia.
          </p>
        </div>

        {/* Countdown (320px-safe grid, isolated 1s timer) */}
        <div className="shrink-0">
          <CountdownClock targetDate={room.settings.targetDate} />
        </div>
      </div>
    </section>
  );
});
