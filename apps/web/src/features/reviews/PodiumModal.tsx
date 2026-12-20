import { useEffect, useState } from 'react';
import type { PodiumResponse } from '@doomsday/shared';
import { Award, Flame, Globe2, Star, Trophy } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import { useRoom } from '../../store/RoomContext';

export function PodiumModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { fetchPodium } = useRoom();
  const [data, setData] = useState<PodiumResponse | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    void fetchPodium()
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, fetchPodium]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Pódio da Maratona"
      maxWidthClass="max-w-xl"
    >
      {loading && (
        <div className="py-8 text-center text-xs text-zinc-400">
          Calculando ranking e prêmios da sala...
        </div>
      )}

      {!loading && data && (
        <div className="space-y-5">
          {data.rankedMovies.length === 0 ? (
            <div className="py-8 text-center text-sm text-zinc-400">
              Ainda não há avaliações suficientes. Avaliem os filmes para montar o Pódio!
            </div>
          ) : (
            <>
              {/* Awards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="p-3 rounded-xl bg-obsidian-950/90 border border-rose-500/35 space-y-1">
                  <div className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-rose-300">
                    <Globe2 className="w-3.5 h-3.5" />
                    Universo Favorito
                  </div>
                  <div className="font-display text-sm font-bold text-white truncate">
                    {data.awards.favoriteUniverse?.universe ?? '—'}
                  </div>
                  {data.awards.favoriteUniverse && (
                    <div className="text-[11px] text-zinc-400">
                      Média {data.awards.favoriteUniverse.averageRating}★
                    </div>
                  )}
                </div>

                <div className="p-3 rounded-xl bg-obsidian-950/90 border border-sky-400/35 space-y-1">
                  <div className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-sky-300">
                    <Award className="w-3.5 h-3.5" />
                    Crítico Mais Ativo
                  </div>
                  <div className="font-display text-sm font-bold text-white truncate">
                    {data.awards.mostActiveCritic?.participantName ?? '—'}
                  </div>
                  {data.awards.mostActiveCritic && (
                    <div className="text-[11px] text-zinc-400">
                      {data.awards.mostActiveCritic.reviewCount}{' '}
                      {data.awards.mostActiveCritic.reviewCount === 1
                        ? 'avaliação'
                        : 'avaliações'}
                    </div>
                  )}
                </div>

                <div className="p-3 rounded-xl bg-obsidian-950/90 border border-zinc-600/70 space-y-1">
                  <div className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-200">
                    <Flame className="w-3.5 h-3.5 text-crimson-400" />
                    Mais Polêmico
                  </div>
                  <div className="font-display text-sm font-bold text-white truncate">
                    {data.awards.mostDivisiveMovie?.shortTitle ?? '—'}
                  </div>
                  {data.awards.mostDivisiveMovie && (
                    <div className="text-[11px] text-zinc-400">
                      Dispersão {data.awards.mostDivisiveMovie.ratingStdDev}
                    </div>
                  )}
                </div>
              </div>

              {/* Ranked Movies */}
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {data.rankedMovies.map((item, idx) => (
                  <div
                    key={item.movieId}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-obsidian-950/90 border border-zinc-800"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-7 h-7 rounded-lg flex items-center justify-center font-display text-sm font-bold shrink-0 ${
                          idx === 0
                            ? 'bg-rose-500 text-white'
                            : idx === 1
                              ? 'bg-slate-300 text-obsidian-950'
                              : idx === 2
                                ? 'bg-zinc-600 text-white'
                                : 'bg-zinc-800 text-zinc-300'
                        }`}
                      >
                        {idx === 0 ? <Trophy className="w-3.5 h-3.5" /> : `#${idx + 1}`}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-bold text-white truncate">
                          {item.title}
                        </div>
                        <div className="text-[11px] text-zinc-400">
                          {item.universe} • {item.reviewCount}{' '}
                          {item.reviewCount === 1 ? 'voto' : 'votos'}
                        </div>
                      </div>
                    </div>

                    <div className="inline-flex items-center gap-1 text-yellow-300 font-display text-base font-bold shrink-0">
                      <Star className="w-4 h-4 fill-yellow-300" />
                      {item.averageRating}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
