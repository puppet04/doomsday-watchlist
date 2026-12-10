import { useEffect, useState } from 'react';
import { computeCountdown } from '@doomsday/shared';
import { useRoom } from '../../store/RoomContext';

export function HeroSection() {
  const { room } = useRoom();
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  if (!room) return null;

  const countdown = computeCountdown(room.settings.targetDate, nowMs);

  return (
    <section className="mb-6 rounded-3xl glass-panel border border-emerald-500/25 p-5 sm:p-8 relative overflow-hidden">
      <div className="absolute -right-12 -top-12 w-56 h-56 rounded-full bg-emerald-500/10 blur-3xl pointer-events-none" />

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 relative z-10">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-doom-400 text-[11px] font-bold uppercase tracking-widest">
            <span>Doomsday Countdown</span>
            <span>•</span>
            <span>Sindicato Latveria</span>
          </div>

          <h1 className="font-display text-3xl sm:text-5xl font-bold uppercase tracking-wide text-white leading-none">
            {room.settings.title}
          </h1>

          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            Lista curada dos pré-requisitos essenciais do MCU e Multiverso para assistir junto em call até a estreia.
          </p>
        </div>

        {/* Countdown (320px-safe grid) */}
        <div className="shrink-0">
          {countdown.isReleased ? (
            <div className="px-4 py-3 rounded-2xl bg-emerald-500/20 border border-doom-400/50 text-center">
              <div className="font-display text-xl sm:text-2xl font-bold uppercase text-doom-400">
                Doomsday Chegou!
              </div>
              <div className="text-xs text-emerald-200 mt-0.5">
                A estreia já foi lançada — hora de maratonar!
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-1.5 sm:gap-2.5 text-center">
              {[
                { label: 'Dias', value: String(countdown.days).padStart(2, '0') },
                { label: 'Horas', value: String(countdown.hours).padStart(2, '0') },
                { label: 'Min', value: String(countdown.minutes).padStart(2, '0') },
                { label: 'Seg', value: String(countdown.seconds).padStart(2, '0') },
              ].map((tile) => (
                <div
                  key={tile.label}
                  className="min-w-0 px-2 sm:px-3.5 py-2 sm:py-2.5 rounded-xl bg-obsidian-950/90 border border-emerald-500/30"
                >
                  <div className="font-display text-xl sm:text-3xl font-bold text-white leading-none tabular-nums">
                    {tile.value}
                  </div>
                  <div className="text-[10px] sm:text-[11px] uppercase tracking-wider text-emerald-400 font-semibold mt-1">
                    {tile.label}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
