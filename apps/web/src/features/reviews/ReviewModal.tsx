import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { computeAverageRating } from '@doomsday/shared';
import { AlertTriangle, Eye, Star, Trash2 } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import { useRoom } from '../../store/RoomContext';

export function ReviewModal() {
  const {
    room,
    me,
    activeReviewMovieId,
    setActiveReviewMovieId,
    upsertReview,
    deleteReview,
  } = useRoom();

  const movie = room?.movies.find((m) => m.id === activeReviewMovieId) ?? null;
  const reviews = (movie && room ? room.reviews[movie.id] : []) ?? [];
  const myExisting = me
    ? reviews.find((r) => r.participantId === me.id)
    : undefined;

  const [stars, setStars] = useState(5);
  const [comment, setComment] = useState('');
  const [hasSpoilers, setHasSpoilers] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Set<string>>(() => new Set());
  const [saving, setSaving] = useState(false);

  const handleClose = useCallback(() => {
    setActiveReviewMovieId(null);
  }, [setActiveReviewMovieId]);

  useEffect(() => {
    if (!activeReviewMovieId) return;
    setStars(myExisting?.stars ?? 5);
    setComment(myExisting?.comment ?? '');
    setHasSpoilers(myExisting?.hasSpoilers ?? false);
    setRevealedIds(new Set());
  }, [activeReviewMovieId, myExisting?.stars, myExisting?.comment, myExisting?.hasSpoilers]);

  if (!room || !movie) return null;

  const avg = computeAverageRating(reviews);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await upsertReview(movie.id, {
        stars,
        comment: comment.trim(),
        hasSpoilers,
      });
    } finally {
      setSaving(false);
    }
  };

  const toggleRevealSpoiler = (participantId: string) => {
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(participantId)) next.delete(participantId);
      else next.add(participantId);
      return next;
    });
  };

  return (
    <Modal
      open={Boolean(activeReviewMovieId)}
      onClose={handleClose}
      title={`Avaliações — ${movie.shortTitle}`}
      maxWidthClass="max-w-lg"
    >
      <div className="mb-4 flex items-center justify-between gap-2 text-xs text-zinc-300">
        <span className="font-semibold text-white truncate">{movie.title}</span>
        {avg.count > 0 ? (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-700 text-yellow-300 font-bold shrink-0">
            <Star className="w-3.5 h-3.5 fill-yellow-300" />
            {avg.average} ({avg.count})
          </span>
        ) : (
          <span className="text-zinc-500 shrink-0">Sem notas ainda</span>
        )}
      </div>

      {/* Form */}
      <form onSubmit={handleSubmit} className="space-y-3 pb-4 border-b border-zinc-800">
        <div>
          <div className="text-xs font-semibold text-zinc-300 mb-1.5">Sua Nota</div>
          <div className="flex items-center gap-1.5">
            {[1, 2, 3, 4, 5].map((value) => (
              <button
                key={value}
                type="button"
                aria-label={`${value} ${value === 1 ? 'estrela' : 'estrelas'}`}
                onClick={() => setStars(value)}
                className={`p-2 rounded-xl border transition cursor-pointer ${
                  value <= stars
                    ? 'bg-rose-500/20 border-crimson-400/60 text-yellow-300'
                    : 'bg-obsidian-950 border-zinc-800 text-zinc-600 hover:text-zinc-400'
                }`}
              >
                <Star
                  className={`w-5 h-5 ${value <= stars ? 'fill-yellow-300' : ''}`}
                />
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <label htmlFor="review-comment" className="font-semibold text-zinc-300">
              Comentário (opcional)
            </label>
            <span className="text-zinc-400 tabular-nums">{comment.length} / 200</span>
          </div>
          <textarea
            id="review-comment"
            rows={3}
            maxLength={200}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="O que achou desse filme na maratona?"
            className="w-full px-3.5 py-2.5 rounded-xl bg-obsidian-950 border border-zinc-700 focus:border-crimson-400 focus:outline-none text-xs text-white resize-none"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex items-center gap-2 text-xs text-rose-200 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={hasSpoilers}
              onChange={(e) => setHasSpoilers(e.target.checked)}
              className="accent-rose-500"
            />
            <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
            Contém spoilers
          </label>

          <div className="flex items-center gap-2">
            {myExisting && (
              <button
                type="button"
                onClick={() => void deleteReview(movie.id)}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-obsidian-950 hover:bg-red-500/20 border border-zinc-700 hover:border-red-500/40 text-xs text-red-300 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Excluir
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-crimson-400 text-white text-xs font-bold uppercase tracking-wider cursor-pointer"
            >
              {saving ? 'Salvando...' : 'Salvar Avaliação'}
            </button>
          </div>
        </div>
      </form>

      {/* Reviews List */}
      <div className="mt-4 space-y-2.5 max-h-60 overflow-y-auto pr-1">
        {reviews.length === 0 ? (
          <p className="text-xs text-zinc-500 text-center py-4">
            Seja o primeiro da call a avaliar este título!
          </p>
        ) : (
          reviews.map((rev) => {
            const isHiddenSpoiler =
              rev.hasSpoilers &&
              rev.participantId !== me?.id &&
              !revealedIds.has(rev.participantId);

            return (
              <div
                key={rev.participantId}
                className="p-3 rounded-xl bg-obsidian-950/90 border border-zinc-800 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-white">{rev.participantName}</span>
                  <div className="flex items-center gap-2">
                    <span className="text-yellow-300 font-bold">
                      {'★'.repeat(rev.stars)}
                      <span className="text-zinc-700">{'★'.repeat(5 - rev.stars)}</span>
                    </span>
                    <span className="text-[10px] text-zinc-500">
                      {new Date(rev.updatedAt).toLocaleDateString('pt-BR')}
                    </span>
                  </div>
                </div>

                {rev.comment &&
                  (isHiddenSpoiler ? (
                    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-rose-500/15 border border-rose-400/40">
                      <span className="text-xs text-rose-100">
                        ⚠️ Comentário marcado com spoiler
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleRevealSpoiler(rev.participantId)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-crimson-400 text-white text-[11px] font-bold cursor-pointer"
                      >
                        <Eye className="w-3 h-3" />
                        Revelar spoiler
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-300 leading-relaxed break-words">
                      {rev.comment}
                    </p>
                  ))}
              </div>
            );
          })
        )}
      </div>
    </Modal>
  );
}
