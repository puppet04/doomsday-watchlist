import { useEffect, useState, type FormEvent } from 'react';
import { CURATED_UNIVERSES, type TmdbSearchResult } from '@doomsday/shared';
import { useRoom } from '../../store/RoomContext';
import { Modal } from '../../components/ui/Modal';

export function CustomMovieModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { health, isSoloMode, addCustomMovie, searchTmdb, showToast } = useRoom();

  const [title, setTitle] = useState('');
  const [shortTitle, setShortTitle] = useState('');
  const [year, setYear] = useState('2026');
  const [minutes, setMinutes] = useState('120');
  const [universe, setUniverse] = useState<string>(CURATED_UNIVERSES[0]);
  const [description, setDescription] = useState('');
  const [posterUrl, setPosterUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [tmdbQuery, setTmdbQuery] = useState('');
  const [tmdbResults, setTmdbResults] = useState<TmdbSearchResult[]>([]);
  const [searchingTmdb, setSearchingTmdb] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setTmdbResults([]);
  }, [open]);

  const handleTmdbSearch = async () => {
    if (!tmdbQuery.trim()) return;
    setSearchingTmdb(true);
    try {
      const results = await searchTmdb(tmdbQuery.trim());
      setTmdbResults(results);
      if (results.length === 0) {
        showToast('Nenhum resultado encontrado no TMDB.', 'info');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao buscar no TMDB.', 'error');
    } finally {
      setSearchingTmdb(false);
    }
  };

  const applyTmdbResult = (item: TmdbSearchResult) => {
    setTitle(item.title);
    setShortTitle(item.title.toUpperCase().slice(0, 40));
    if (item.year) setYear(item.year);
    if (item.posterUrl) setPosterUrl(item.posterUrl);
    if (item.overview) setDescription(item.overview.slice(0, 260));
    setTmdbResults([]);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsedMinutes = Number.parseInt(minutes, 10);
    if (!title.trim()) {
      setError('Informe o título do filme ou série.');
      return;
    }
    if (!Number.isFinite(parsedMinutes) || parsedMinutes <= 0) {
      setError('Informe a duração em minutos (maior que 0).');
      return;
    }
    setSubmitting(true);
    try {
      await addCustomMovie({
        title: title.trim(),
        ...(shortTitle.trim() ? { shortTitle: shortTitle.trim() } : {}),
        year: year.trim() || '2026',
        minutes: parsedMinutes,
        universe: universe.trim() || CURATED_UNIVERSES[0],
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(posterUrl.trim() ? { posterUrl: posterUrl.trim() } : {}),
      });
      setTitle('');
      setShortTitle('');
      setDescription('');
      setPosterUrl('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao adicionar título.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Adicionar Filme Bônus" maxWidthClass="max-w-lg">
      {!isSoloMode && health?.tmdbEnabled && (
        <div className="mb-4 p-3 rounded-xl bg-obsidian-950/90 border border-rose-500/35 space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-wider text-rose-300">
            Buscar Pôster no TMDB
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={tmdbQuery}
              onChange={(e) => setTmdbQuery(e.target.value)}
              placeholder="Ex: Demolidor, Quarteto Fantástico..."
              className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-obsidian-900 border border-zinc-700 text-xs text-white focus:border-crimson-400 focus:outline-none"
            />
            <button
              type="button"
              disabled={searchingTmdb}
              onClick={() => void handleTmdbSearch()}
              className="px-3 py-2 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-crimson-400 cursor-pointer shrink-0"
            >
              {searchingTmdb ? 'Buscando...' : 'Buscar'}
            </button>
          </div>
          {tmdbResults.length > 0 && (
            <div className="max-h-40 overflow-y-auto space-y-1.5 pt-1">
              {tmdbResults.map((item) => (
                <button
                  key={`${item.mediaType}-${item.tmdbId}`}
                  type="button"
                  onClick={() => applyTmdbResult(item)}
                  className="w-full text-left flex items-center gap-2.5 p-2 rounded-lg bg-obsidian-900 hover:bg-obsidian-800 border border-zinc-800 text-xs cursor-pointer"
                >
                  {item.posterUrl && (
                    <img
                      src={item.posterUrl}
                      alt={item.title}
                      className="w-8 h-12 object-cover rounded shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="font-semibold text-white truncate">{item.title}</div>
                    <div className="text-[11px] text-zinc-400">
                      {item.year || '—'} • {item.mediaType === 'tv' ? 'Série' : 'Filme'}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label className="block text-xs font-semibold text-zinc-300 mb-1">Título</label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ex: Homem de Ferro"
            className="w-full px-3.5 py-2.5 rounded-xl bg-obsidian-950 border border-zinc-700 text-sm text-white focus:border-crimson-400 focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div>
            <label className="block text-xs font-semibold text-zinc-300 mb-1">Ano</label>
            <input
              type="text"
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-obsidian-950 border border-zinc-700 text-sm text-white focus:border-crimson-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-zinc-300 mb-1">Duração (min)</label>
            <input
              type="number"
              min={1}
              max={2000}
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-obsidian-950 border border-zinc-700 text-sm text-white focus:border-crimson-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-zinc-300 mb-1">Universo</label>
            <select
              value={universe}
              onChange={(e) => setUniverse(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-obsidian-950 border border-zinc-700 text-sm text-white focus:border-crimson-400 focus:outline-none"
            >
              {CURATED_UNIVERSES.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
              <option value="Extra / Bônus">Extra / Bônus</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-zinc-300 mb-1">
            URL do Pôster <span className="text-zinc-500">(opcional — usa arte SVG se vazio)</span>
          </label>
          <input
            type="url"
            value={posterUrl}
            onChange={(e) => setPosterUrl(e.target.value)}
            placeholder="https://image.tmdb.org/t/p/w500/..."
            className="w-full px-3.5 py-2 rounded-xl bg-obsidian-950 border border-zinc-700 text-xs text-white focus:border-crimson-400 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-zinc-300 mb-1">Descrição</label>
          <textarea
            rows={2}
            maxLength={400}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Por que esse título entrou na maratona?"
            className="w-full px-3.5 py-2 rounded-xl bg-obsidian-950 border border-zinc-700 text-xs text-white focus:border-crimson-400 focus:outline-none resize-none"
          />
        </div>

        {error && <p className="text-xs text-red-400">{error}</p>}

        <button
          type="submit"
          disabled={submitting}
          className="w-full py-3 rounded-xl bg-rose-600 hover:bg-crimson-400 text-white font-display text-base font-bold uppercase tracking-wider transition cursor-pointer"
        >
          {submitting ? 'Adicionando...' : 'Adicionar à Maratona'}
        </button>
      </form>
    </Modal>
  );
}
