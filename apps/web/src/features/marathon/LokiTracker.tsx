import { LOKI_EPISODES } from '@doomsday/shared';
import { ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { useRoom } from '../../store/RoomContext';

export function LokiTracker() {
  const { room, me, updateLoki } = useRoom();
  const [expanded, setExpanded] = useState(false);

  if (!room) return null;

  const isLockedForMe = room.settings.lockProgress && !me?.isHost;
  const visibleEpisodes =
    room.lokiMode === 'short'
      ? LOKI_EPISODES.filter((ep) => ep.isKey)
      : LOKI_EPISODES;
  const watchedCount = visibleEpisodes.filter((ep) => Boolean(room.lokiEpisodes[ep.id])).length;

  return (
    <section
      aria-label="Guia de Episódios de Loki"
      className="mb-6 rounded-2xl glass-panel border border-emerald-500/25 p-4"
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-doom-400/40 flex items-center justify-center text-doom-400 font-display font-bold shrink-0">
            L
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-base font-bold uppercase tracking-wide text-white">
                Guia Loki (T1 & T2)
              </span>
              <span className="px-2 py-0.5 rounded-full bg-obsidian-950 border border-emerald-500/30 text-[11px] font-semibold text-emerald-300">
                {watchedCount} / {visibleEpisodes.length} eps
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Alterne entre assistir todos os 12 episódios ou apenas os 5 episódios essenciais para Doomsday.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 rounded-xl bg-obsidian-950 border border-slate-800">
            <button
              type="button"
              disabled={isLockedForMe}
              onClick={() => void updateLoki({ mode: 'full' })}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer disabled:opacity-50 ${
                room.lokiMode === 'full'
                  ? 'bg-emerald-500 text-obsidian-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Completo (12 eps)
            </button>
            <button
              type="button"
              disabled={isLockedForMe}
              onClick={() => void updateLoki({ mode: 'short' })}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer disabled:opacity-50 ${
                room.lokiMode === 'short'
                  ? 'bg-emerald-500 text-obsidian-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Enxuto (5 eps)
            </button>
          </div>

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-obsidian-950 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 cursor-pointer"
          >
            Episódios
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="mt-4 pt-3 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {visibleEpisodes.map((ep) => {
            const checked = Boolean(room.lokiEpisodes[ep.id]);
            return (
              <label
                key={ep.id}
                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs cursor-pointer transition ${
                  checked
                    ? 'bg-emerald-500/15 border-doom-400/50 text-emerald-100'
                    : 'bg-obsidian-950/80 border-slate-800 text-slate-300 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={isLockedForMe}
                    onChange={(e) =>
                      void updateLoki({
                        episodeToggle: { id: ep.id, watched: e.target.checked },
                      })
                    }
                    className="accent-emerald-500 shrink-0"
                  />
                  <span className="truncate font-medium">{ep.label}</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {ep.isKey && (
                    <span
                      title="Episódio-chave"
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-300 text-[10px] font-bold"
                    >
                      <Sparkles className="w-2.5 h-2.5" />
                      Chave
                    </span>
                  )}
                  <span className="text-[10px] text-slate-500">{ep.minutes}m</span>
                </div>
              </label>
            );
          })}
        </div>
      )}
    </section>
  );
}
