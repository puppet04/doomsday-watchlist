import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Film,
  Link2,
  Loader2,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Tv,
  X,
} from 'lucide-react';
import {
  CURATED_UNIVERSES,
  SafeHttpUrlSchema,
  type CatalogSearchResult,
} from '@doomsday/shared';
import { useRoom } from '../../store/RoomContext';
import { Modal } from '../../components/ui/Modal';
import {
  QUICK_MOVIE_SUGGESTIONS,
  type QuickSuggestionCategory,
} from './quickSuggestions';

const SOURCE_LABELS: Record<CatalogSearchResult['source'], string> = {
  tmdb: 'TMDB',
  imdb: 'IMDb',
  tvmaze: 'TVMaze',
};

const SUGGESTION_CATEGORY_TABS: ReadonlyArray<{
  id: 'all' | QuickSuggestionCategory;
  label: string;
}> = [
  { id: 'all', label: 'Todos' },
  { id: 'marvel', label: 'Marvel' },
  { id: 'disney', label: 'Disney / Pixar' },
  { id: 'starwars', label: 'Star Wars' },
];

function inferUniverse(item: CatalogSearchResult): string {
  const maybeUniverse = (item as { universe?: string }).universe;
  if (maybeUniverse) return maybeUniverse;
  const text = `${item.title} ${item.originalTitle ?? ''} ${item.overview}`.toLowerCase();
  if (
    text.includes('star wars') ||
    text.includes('mandalorian') ||
    text.includes('andor') ||
    text.includes('ahsoka') ||
    text.includes('jedi') ||
    text.includes('sith') ||
    text.includes('obi-wan')
  ) {
    return 'Star Wars';
  }
  if (
    text.includes('disney') ||
    text.includes('pixar') ||
    text.includes('toy story') ||
    text.includes('rei leão') ||
    text.includes('lion king') ||
    text.includes('incríveis') ||
    text.includes('incredibles') ||
    text.includes('divertida mente') ||
    text.includes('inside out') ||
    text.includes('ratatouille') ||
    text.includes('moana') ||
    text.includes('frozen') ||
    text.includes('wall-e') ||
    text.includes('zootopia') ||
    text.includes('encanto') ||
    text.includes('carros') ||
    text.includes('procurando nemo') ||
    text.includes('monstros s.a')
  ) {
    return 'Disney / Pixar';
  }
  if (text.includes('x-men') || text.includes('deadpool') || text.includes('wolverine')) {
    return 'Terra-10005';
  }
  if (text.includes('quarteto') || text.includes('fantastic four')) {
    return 'Terra-828';
  }
  if (text.includes('loki') || text.includes('multivers')) {
    return 'Multiverso / AVT';
  }
  if (
    text.includes('vingador') ||
    text.includes('avengers') ||
    text.includes('homem-aranha') ||
    text.includes('spider-man') ||
    text.includes('homem de ferro') ||
    text.includes('iron man') ||
    text.includes('demolidor') ||
    text.includes('daredevil') ||
    text.includes('wanda') ||
    text.includes('guardi') ||
    text.includes('guardians') ||
    text.includes('capitão') ||
    text.includes('thor') ||
    text.includes('pantera') ||
    text.includes('marvel') ||
    text.includes('hulk') ||
    text.includes('doutor estranho') ||
    text.includes('cavaleiro da lua') ||
    text.includes('agatha')
  ) {
    return 'Marvel';
  }
  return 'Extra / Bônus';
}

function isLinkQuery(raw: string): boolean {
  return /(?:letterboxd\.com\/film\/|imdb\.com\/title\/|themoviedb\.org\/(?:movie|tv)\/|^tt\d{6,10}$)/i.test(
    raw.trim()
  );
}

export function CustomMovieModal({
  open,
  onClose,
  onAdded,
}: {
  open: boolean;
  onClose: () => void;
  onAdded?: () => void;
}) {
  const { room, isSoloMode, addCustomMovie, searchCatalog, showToast } = useRoom();

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CatalogSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [quickAddingId, setQuickAddingId] = useState<string | null>(null);
  const [suggestionCategory, setSuggestionCategory] = useState<'all' | QuickSuggestionCategory>(
    'all'
  );

  const [manualOpen, setManualOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [shortTitle, setShortTitle] = useState('');
  const [year, setYear] = useState('2026');
  const [minutes, setMinutes] = useState('120');
  const [universe, setUniverse] = useState<string>('Marvel');
  const [description, setDescription] = useState('');
  const [posterUrl, setPosterUrl] = useState('');
  const [mediaType, setMediaType] = useState<'movie' | 'tv'>('movie');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);

  const searchSeqRef = useRef(0);
  const titleInputRef = useRef<HTMLInputElement>(null);

  const existingTitleSet = useMemo(() => {
    const set = new Set<string>();
    for (const m of room?.movies ?? []) {
      set.add(
        m.title
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .trim()
      );
    }
    return set;
  }, [room?.movies]);

  const isAlreadyInRoom = (candidateTitle: string) =>
    existingTitleSet.has(
      candidateTitle
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
    );

  const filteredSuggestions = useMemo(() => {
    if (suggestionCategory === 'all') return QUICK_MOVIE_SUGGESTIONS;
    return QUICK_MOVIE_SUGGESTIONS.filter((item) => item.category === suggestionCategory);
  }, [suggestionCategory]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSearchError(null);
    setResults([]);
    setHasSearched(false);
    setQuery('');
    setSuggestionCategory('all');
    setManualOpen(false);
    setPreviewFailed(false);
  }, [open]);

  const runSearch = async (rawQuery: string) => {
    const trimmed = rawQuery.trim();
    if (!trimmed) {
      setResults([]);
      setHasSearched(false);
      setSearchError(null);
      return;
    }
    const seq = ++searchSeqRef.current;
    setSearching(true);
    setSearchError(null);
    try {
      const found = await searchCatalog(trimmed);
      if (seq !== searchSeqRef.current) return;
      setResults(found);
      setHasSearched(true);
    } catch (err) {
      if (seq !== searchSeqRef.current) return;
      setSearchError(err instanceof Error ? err.message : 'Erro ao buscar título.');
      setHasSearched(true);
    } finally {
      if (seq === searchSeqRef.current) {
        setSearching(false);
      }
    }
  };

  // Debounced search for >= 3 characters (skip while clearing)
  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length === 0) {
      setResults([]);
      setHasSearched(false);
      setSearchError(null);
      return;
    }
    if (trimmed.length < 3 && !isLinkQuery(trimmed)) return;
    const timer = window.setTimeout(() => {
      void runSearch(trimmed);
    }, isLinkQuery(trimmed) ? 150 : 450);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, open]);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runSearch(query);
  };

  const handleQuickAdd = async (item: CatalogSearchResult) => {
    if (quickAddingId) return;
    setQuickAddingId(item.id);
    setError(null);
    try {
      const defaultMinutes = item.minutes ?? (item.mediaType === 'tv' ? 300 : 120);
      await addCustomMovie({
        title: item.title,
        shortTitle: ((item as { shortTitle?: string }).shortTitle ?? item.title)
          .toUpperCase()
          .slice(0, 40),
        year: item.year || '2026',
        minutes: defaultMinutes,
        universe: inferUniverse(item),
        mediaType: item.mediaType,
        ...(item.tmdbId ? { tmdbId: item.tmdbId } : {}),
        ...(item.overview ? { description: item.overview.slice(0, 260) } : {}),
        ...(item.posterUrl ? { posterUrl: item.posterUrl } : {}),
      });
      onAdded?.();
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao adicionar título.', 'error');
    } finally {
      setQuickAddingId(null);
    }
  };

  const handleFillManual = (item: CatalogSearchResult) => {
    setTitle(item.title);
    setShortTitle(
      ((item as { shortTitle?: string }).shortTitle ?? item.title).toUpperCase().slice(0, 40)
    );
    setYear(item.year || '2026');
    setMinutes(String(item.minutes ?? (item.mediaType === 'tv' ? 300 : 120)));
    setUniverse(inferUniverse(item));
    setMediaType(item.mediaType);
    setDescription(item.overview ? item.overview.slice(0, 260) : '');
    setPosterUrl(item.posterUrl ?? '');
    setPreviewFailed(false);
    setManualOpen(true);
    setError(null);
    window.setTimeout(() => {
      titleInputRef.current?.focus();
    }, 50);
  };

  const handleSubmitManual = async (e: FormEvent) => {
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
        universe: universe.trim() || 'Marvel',
        mediaType,
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(posterUrl.trim() ? { posterUrl: posterUrl.trim() } : {}),
      });
      setTitle('');
      setShortTitle('');
      setDescription('');
      setPosterUrl('');
      onAdded?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao adicionar título.');
    } finally {
      setSubmitting(false);
    }
  };

  const validPreviewUrl = useMemo(() => {
    const trimmed = posterUrl.trim();
    if (!trimmed) return null;
    const parsed = SafeHttpUrlSchema.safeParse(trimmed);
    return parsed.success ? parsed.data : null;
  }, [posterUrl]);

  const showSuggestions = query.trim().length === 0 && !hasSearched;

  return (
    <Modal open={open} onClose={onClose} title="Adicionar Filme ou Série" maxWidthClass="max-w-xl">
      <div className="space-y-4">
        {/* Smart search bar (plain text + Letterboxd/IMDb/TMDB links) */}
        <form onSubmit={handleSearchSubmit} className="space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <label
              htmlFor="catalog-search-input"
              className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-rose-300"
            >
              <Search className="w-3.5 h-3.5" />
              Buscar no Catálogo ou Colar Link
            </label>
            <span className="inline-flex items-center gap-1 text-[10px] text-zinc-400">
              <Link2 className="w-3 h-3 text-rose-400" />
              Letterboxd • IMDb • TMDB
            </span>
          </div>
          <p className="text-[11px] text-zinc-400">
            Digite o nome ou cole um link do Letterboxd, IMDb ou TMDB — capa, ano e duração são
            puxados automaticamente.
          </p>

          <div className="flex gap-2">
            <div className="relative flex-1 min-w-0">
              <input
                id="catalog-search-input"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Ex: Homem de Ferro, Toy Story, Demolidor, ou link do Letterboxd/IMDb..."
                className="w-full pl-3.5 pr-8 py-2.5 rounded-xl bg-obsidian-950 border border-zinc-700 text-sm text-white placeholder-zinc-500 focus:border-crimson-400 focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  aria-label="Limpar busca"
                  onClick={() => {
                    setQuery('');
                    setResults([]);
                    setHasSearched(false);
                    setSearchError(null);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <button
              type="submit"
              disabled={searching || !query.trim()}
              className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-crimson-400 disabled:opacity-50 text-white text-xs font-bold uppercase tracking-wider transition cursor-pointer shrink-0 inline-flex items-center gap-1.5"
            >
              {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              Buscar
            </button>
          </div>
          {isSoloMode && (
            <p className="text-[11px] text-zinc-400">
              No Modo Solo a busca filtra as sugestões rápidas. Conecte uma sala online para buscar
              em IMDb, TVMaze e links do Letterboxd.
            </p>
          )}
        </form>

        {/* Search feedback / results */}
        {searchError && (
          <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
            {searchError}
          </div>
        )}

        {searching && (
          <div className="flex items-center justify-center gap-2 py-6 text-xs text-zinc-400">
            <Loader2 className="w-4 h-4 animate-spin text-rose-400" />
            Buscando pôster, ano e duração...
          </div>
        )}

        {!searching && hasSearched && results.length === 0 && !searchError && (
          <div className="py-5 text-center rounded-xl bg-obsidian-950/70 border border-zinc-800 space-y-2">
            <p className="text-xs text-zinc-400">
              Nenhum título encontrado para <strong className="text-zinc-200">{query}</strong>.
            </p>
            <button
              type="button"
              onClick={() => {
                setTitle(query.trim());
                setManualOpen(true);
              }}
              className="text-xs font-semibold text-rose-300 hover:text-rose-200 underline underline-offset-2 cursor-pointer"
            >
              Preencher manualmente
            </button>
          </div>
        )}

        {!searching && results.length > 0 && (
          <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
            {results.map((item) => {
              const added = isAlreadyInRoom(item.title);
              return (
                <div
                  key={item.id}
                  className="flex items-center gap-3 p-2.5 rounded-xl bg-obsidian-950/90 border border-zinc-800 hover:border-rose-500/40 transition"
                >
                  <div className="w-11 h-16 rounded-lg overflow-hidden bg-obsidian-900 border border-zinc-800 shrink-0 flex items-center justify-center">
                    {item.posterUrl ? (
                      <img
                        src={item.posterUrl}
                        alt={item.title}
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <Film className="w-4 h-4 text-zinc-600" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs sm:text-sm font-bold text-white truncate">
                        {item.title}
                      </span>
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-zinc-800 text-[10px] font-semibold uppercase text-zinc-300">
                        {item.mediaType === 'tv' ? (
                          <Tv className="w-2.5 h-2.5" />
                        ) : (
                          <Film className="w-2.5 h-2.5" />
                        )}
                        {item.mediaType === 'tv' ? 'Série' : 'Filme'}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 text-[10px] font-semibold text-rose-200">
                        {SOURCE_LABELS[item.source]}
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">
                      {item.year || 'Ano n/d'}
                      {item.minutes ? ` • ${item.minutes} min` : ' • ~120 min (editável)'}
                    </div>
                    {item.overview && (
                      <p className="text-[11px] text-zinc-500 line-clamp-1 mt-0.5">
                        {item.overview}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleFillManual(item)}
                      title="Editar detalhes antes de adicionar"
                      className="p-2 rounded-lg bg-obsidian-900 hover:bg-obsidian-800 border border-zinc-700 text-zinc-300 hover:text-white transition cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={quickAddingId !== null}
                      onClick={() => void handleQuickAdd(item)}
                      className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-[11px] font-bold uppercase tracking-wider transition cursor-pointer disabled:opacity-50 ${
                        added
                          ? 'bg-zinc-800 text-zinc-300 border border-zinc-700'
                          : 'bg-rose-600 hover:bg-crimson-400 text-white'
                      }`}
                    >
                      {quickAddingId === item.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" />
                      )}
                      {added ? 'Add +' : 'Adicionar'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Quick suggestions (1-click) */}
        {showSuggestions && !searching && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-zinc-300">
                <Sparkles className="w-3.5 h-3.5 text-rose-400" />
                Sugestões Rápidas (1 clique)
              </div>
              <div
                className="flex flex-wrap items-center gap-1"
                role="group"
                aria-label="Filtrar sugestões por categoria"
              >
                {SUGGESTION_CATEGORY_TABS.map((cat) => {
                  const active = suggestionCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      data-testid={`suggestion-cat-${cat.id}`}
                      onClick={() => setSuggestionCategory(cat.id)}
                      className={`px-2 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider transition cursor-pointer ${
                        active
                          ? 'bg-rose-600 text-white'
                          : 'bg-obsidian-950 border border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-700'
                      }`}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-72 overflow-y-auto pr-0.5">
              {filteredSuggestions.map((item) => {
                const added = isAlreadyInRoom(item.title);
                return (
                  <div
                    key={item.id}
                    className="flex items-center gap-2.5 p-2 rounded-xl bg-obsidian-950/85 border border-zinc-800 hover:border-rose-500/40 transition"
                  >
                    {item.posterUrl && (
                      <img
                        src={item.posterUrl}
                        alt={item.title}
                        className="w-9 h-13 object-cover rounded-md shrink-0 border border-zinc-800"
                        loading="lazy"
                      />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-bold text-white truncate">{item.title}</div>
                      <div className="text-[10px] text-zinc-400">
                        {item.year} • {item.minutes} min
                      </div>
                      <div className="flex items-center gap-1 mt-1">
                        {added ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-200/15 border border-slate-300/30 text-[10px] font-semibold text-slate-200">
                            Na lista
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={quickAddingId !== null}
                            onClick={() => void handleQuickAdd(item)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-600 hover:bg-crimson-400 text-white text-[10px] font-bold uppercase tracking-wider transition cursor-pointer disabled:opacity-50"
                          >
                            {quickAddingId === item.id ? (
                              <Loader2 className="w-2.5 h-2.5 animate-spin" />
                            ) : (
                              <Plus className="w-2.5 h-2.5" />
                            )}
                            Adicionar
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleFillManual(item)}
                          className="p-1 rounded-md text-zinc-400 hover:text-white cursor-pointer"
                          title="Editar antes de adicionar"
                        >
                          <Pencil className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Collapsible manual form */}
        <div className="border-t border-zinc-800/80 pt-3">
          <button
            type="button"
            onClick={() => setManualOpen((prev) => !prev)}
            className="w-full flex items-center justify-between text-xs font-semibold text-zinc-300 hover:text-rose-200 transition cursor-pointer py-1"
          >
            <span>Ou adicionar manualmente</span>
            {manualOpen ? (
              <ChevronUp className="w-4 h-4 text-rose-400" />
            ) : (
              <ChevronDown className="w-4 h-4 text-zinc-400" />
            )}
          </button>

          {manualOpen && (
            <form onSubmit={handleSubmitManual} className="space-y-3 pt-3">
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">Título</label>
                <input
                  ref={titleInputRef}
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
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Duração (min)
                  </label>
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
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Categoria / Universo
                  </label>
                  <select
                    value={universe}
                    onChange={(e) => setUniverse(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-obsidian-950 border border-zinc-700 text-sm text-white focus:border-crimson-400 focus:outline-none"
                  >
                    <option value="Marvel">Marvel</option>
                    <option value="Disney / Pixar">Disney / Pixar</option>
                    <option value="Star Wars">Star Wars</option>
                    {CURATED_UNIVERSES.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                    <option value="Extra / Bônus">Extra / Bônus</option>
                    <option value="Filme / Série">Filme / Série</option>
                    <option value="Animação / Anime">Animação / Anime</option>
                  </select>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    URL do Pôster{' '}
                    <span className="text-zinc-500">(opcional — usa arte SVG se vazio)</span>
                  </label>
                  <input
                    type="url"
                    value={posterUrl}
                    onChange={(e) => {
                      setPosterUrl(e.target.value);
                      setPreviewFailed(false);
                    }}
                    placeholder="https://image.tmdb.org/t/p/w500/..."
                    className="w-full px-3.5 py-2 rounded-xl bg-obsidian-950 border border-zinc-700 text-xs text-white focus:border-crimson-400 focus:outline-none"
                  />
                </div>
                <div className="w-11 h-16 mt-5 rounded-lg overflow-hidden bg-obsidian-950 border border-zinc-800 shrink-0 flex items-center justify-center">
                  {validPreviewUrl && !previewFailed ? (
                    <img
                      src={validPreviewUrl}
                      alt="Prévia do pôster"
                      className="w-full h-full object-cover"
                      onError={() => setPreviewFailed(true)}
                    />
                  ) : (
                    <Film className="w-4 h-4 text-zinc-600" />
                  )}
                </div>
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
          )}
        </div>
      </div>
    </Modal>
  );
}
