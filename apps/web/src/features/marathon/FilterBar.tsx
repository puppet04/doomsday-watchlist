import { memo } from 'react';
import { STATUS_FILTERS, type StatusFilterId } from '@doomsday/shared';
import { LayoutGrid, Plus, Presentation, RotateCcw, Search, X } from 'lucide-react';
import { useRoom } from '../../store/RoomContext';

export type SortOrder = 'order' | 'runtime_asc' | 'runtime_desc' | 'rating_desc';
export type CatalogTab = 'all' | 'avengers' | 'custom';

interface FilterBarProps {
  catalogTab?: CatalogTab;
  onCatalogTabChange?: (tab: CatalogTab) => void;
  curatedCount?: number;
  customCount?: number;
  availableUniverses: readonly string[];
  universeFilter: string;
  onUniverseChange: (universe: string) => void;
  statusFilter: StatusFilterId;
  onStatusChange: (status: StatusFilterId) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  sortBy: SortOrder;
  onSortChange: (sort: SortOrder) => void;
  shownCount?: number;
  totalCount?: number;
  hasActiveFilters?: boolean;
  onClearFilters?: () => void;
  onOpenAddMovie?: () => void;
  selectedWatcherName?: string | null;
  onClearWatcher?: () => void;
}

export const FilterBar = memo(function FilterBar({
  catalogTab = 'all',
  onCatalogTabChange,
  curatedCount,
  customCount,
  availableUniverses,
  universeFilter,
  onUniverseChange,
  statusFilter,
  onStatusChange,
  searchQuery,
  onSearchChange,
  sortBy,
  onSortChange,
  shownCount,
  totalCount,
  hasActiveFilters = false,
  onClearFilters,
  onOpenAddMovie,
  selectedWatcherName = null,
  onClearWatcher,
}: FilterBarProps) {
  const { viewMode, setViewMode } = useRoom();

  const tabItems: Array<{ id: CatalogTab; label: string; count?: number }> = [
    { id: 'all', label: 'Todos', count: totalCount },
    { id: 'avengers', label: 'Maratona Vingadores', count: curatedCount },
    { id: 'custom', label: 'Adicionados', count: customCount },
  ];

  return (
    <div className="mb-6 rounded-2xl glass-panel border border-zinc-800/80 p-3.5 sm:p-4 space-y-3">
      {/* Primary row: Catalog tabs + single Add button + Grid/Slides toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {onCatalogTabChange ? (
          <div
            role="group"
            aria-label="Abas do catálogo"
            className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-obsidian-950 border border-zinc-800 max-w-full"
          >
            {tabItems.map((tab) => {
              const active = catalogTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={active}
                  data-testid={`catalog-tab-${tab.id}`}
                  onClick={() => onCatalogTabChange(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition active:scale-95 cursor-pointer ${
                    active
                      ? 'bg-rose-600 text-white shadow-sm shadow-rose-950/60'
                      : 'text-zinc-400 hover:text-white hover:bg-obsidian-800/70'
                  }`}
                >
                  <span>{tab.label}</span>
                  {typeof tab.count === 'number' && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] leading-none font-bold tabular-nums ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-zinc-800 text-zinc-300'
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ) : (
          <div />
        )}

        <div className="flex flex-wrap items-center gap-2">
          {onOpenAddMovie && (
            <button
              type="button"
              data-testid="filterbar-add-movie-btn"
              onClick={onOpenAddMovie}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-crimson-400 active:scale-95 text-white text-xs font-bold uppercase tracking-wider transition cursor-pointer shadow-sm shadow-rose-950/50"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
              Adicionar Filme / Série
            </button>
          )}

          {/* View Mode toggle (Grade vs Slides) */}
          <div className="inline-flex p-1 rounded-xl bg-obsidian-950 border border-zinc-800">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-rose-600 text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              Grade
            </button>
            <button
              type="button"
              onClick={() => setViewMode('slides')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                viewMode === 'slides'
                  ? 'bg-rose-600 text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Presentation className="w-3.5 h-3.5" />
              Slides
            </button>
          </div>
        </div>
      </div>

      {/* Dynamic Universe / Category filters */}
      <div
        className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-zinc-800/80"
        role="group"
        aria-label="Filtrar por universo"
      >
        {availableUniverses.map((u) => {
          const active = universeFilter === u;
          return (
            <button
              key={u}
              type="button"
              onClick={() => {
                if (u === 'Todos' && universeFilter === 'Todos' && statusFilter !== 'all') {
                  onStatusChange('all');
                }
                onUniverseChange(u);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition active:scale-95 cursor-pointer ${
                active
                  ? 'bg-rose-600 text-white font-bold shadow-sm shadow-rose-900/40'
                  : 'bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-700/80 text-zinc-300'
              }`}
            >
              {u}
            </button>
          );
        })}
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2 border-t border-zinc-800/80">
        {/* Status filters + watcher chip + count */}
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Filtrar por status"
        >
          {STATUS_FILTERS.map((st) => {
            const active = statusFilter === st.id;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => onStatusChange(st.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition active:scale-95 cursor-pointer ${
                  active
                    ? 'bg-rose-500/20 border border-crimson-400/50 text-rose-100'
                    : 'bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-700/80 text-zinc-300'
                }`}
              >
                {st.label}
              </button>
            );
          })}

          {selectedWatcherName && onClearWatcher && (
            <button
              type="button"
              onClick={onClearWatcher}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/20 border border-crimson-400/50 text-[11px] font-semibold text-rose-100 hover:bg-rose-500/30 transition cursor-pointer"
            >
              Vistos por {selectedWatcherName}
              <X className="w-3 h-3" />
            </button>
          )}

          {typeof shownCount === 'number' && typeof totalCount === 'number' && (
            <span className="ml-1 text-[11px] text-zinc-400 font-medium tabular-nums">
              Mostrando {shownCount} de {totalCount}
            </span>
          )}
          {hasActiveFilters && onClearFilters && (
            <button
              type="button"
              onClick={onClearFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-800/80 hover:bg-zinc-700 border border-zinc-700 text-[11px] font-semibold text-zinc-200 transition cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Limpar filtros
            </button>
          )}
        </div>

        {/* Search & Sort */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
          <div className="relative flex-1 sm:w-56">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              role="searchbox"
              aria-label="Buscar título"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Buscar título..."
              className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-obsidian-950 border border-zinc-700 focus:border-crimson-400 focus:outline-none text-xs text-white placeholder-zinc-500"
            />
          </div>

          <select
            aria-label="Ordenar títulos"
            value={sortBy}
            onChange={(e) => onSortChange(e.target.value as SortOrder)}
            className="px-3 py-1.5 rounded-xl bg-obsidian-950 border border-zinc-700 focus:border-crimson-400 focus:outline-none text-xs text-zinc-200 cursor-pointer"
          >
            <option value="order">Ordem da Lista</option>
            <option value="runtime_asc">Duração (menor)</option>
            <option value="runtime_desc">Duração (maior)</option>
            <option value="rating_desc">Maior Nota do Grupo</option>
          </select>
        </div>
      </div>
    </div>
  );
});
