import { memo } from 'react';
import {
  STATUS_FILTERS,
  UNIVERSE_FILTERS,
  type StatusFilterId,
} from '@doomsday/shared';
import { LayoutGrid, Presentation, RotateCcw, Search } from 'lucide-react';
import { useRoom } from '../../store/RoomContext';

export type SortOrder = 'order' | 'runtime_asc' | 'runtime_desc' | 'rating_desc';

interface FilterBarProps {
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
}

export const FilterBar = memo(function FilterBar({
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
}: FilterBarProps) {
  const { viewMode, setViewMode } = useRoom();

  return (
    <div className="mb-6 rounded-2xl glass-panel border border-zinc-800/80 p-3.5 sm:p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {/* Universe filters */}
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar por universo">
          {['Todos', 'Multiverso / AVT', 'Terra-616', 'Terra-10005', 'Terra-828']
            .filter((u) => (UNIVERSE_FILTERS as readonly string[]).includes(u))
            .map((u) => {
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
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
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

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2 border-t border-zinc-800/80">
        {/* Status filters + count */}
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar por status">
          {STATUS_FILTERS.map((st) => {
            const active = statusFilter === st.id;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => onStatusChange(st.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  active
                    ? 'bg-rose-500/20 border border-crimson-400/50 text-rose-100'
                    : 'bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-700/80 text-zinc-300'
                }`}
              >
                {st.label}
              </button>
            );
          })}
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
            <option value="order">Ordem da Maratona</option>
            <option value="runtime_asc">Duração (menor)</option>
            <option value="runtime_desc">Duração (maior)</option>
            <option value="rating_desc">Maior Nota do Grupo</option>
          </select>
        </div>
      </div>
    </div>
  );
});
