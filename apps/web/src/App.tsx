import { lazy, Suspense, useCallback, useMemo, useState } from 'react';
import {
  computeAverageRating,
  getMovieMinutes,
  type StatusFilterId,
} from '@doomsday/shared';
import { RotateCcw } from 'lucide-react';
import { ToastStack } from './components/ui/ToastStack';
import { TopRoomBar } from './features/header/TopRoomBar';
import { HostPanel } from './features/host/HostPanel';
import { LobbyModal } from './features/lobby/LobbyModal';
import { FilterBar, type SortOrder } from './features/marathon/FilterBar';
import { HeroSection } from './features/marathon/HeroSection';
import { MovieCard } from './features/marathon/MovieCard';
import { ProgressDashboard } from './features/marathon/ProgressDashboard';
import { VotingBanner } from './features/voting/VotingBanner';
import { FloatingReactions } from './features/watch-party/FloatingReactions';
import { WatchPartyBar } from './features/watch-party/WatchPartyBar';
import { RoomProvider, useRoom } from './store/RoomContext';

const LiveStreamPanel = lazy(() =>
  import('./features/watch-party/LiveStreamPanel').then((m) => ({
    default: m.LiveStreamPanel,
  }))
);
const SlidesView = lazy(() =>
  import('./features/marathon/SlidesView').then((m) => ({ default: m.SlidesView }))
);
const PodiumModal = lazy(() =>
  import('./features/reviews/PodiumModal').then((m) => ({ default: m.PodiumModal }))
);
const ReviewModal = lazy(() =>
  import('./features/reviews/ReviewModal').then((m) => ({ default: m.ReviewModal }))
);
const ActivityFeedDrawer = lazy(() =>
  import('./features/reviews/ActivityFeedDrawer').then((m) => ({
    default: m.ActivityFeedDrawer,
  }))
);

function WatchlistAppShell() {
  const {
    bootstrapping,
    room,
    viewMode,
    activeReviewMovieId,
    streamState,
    streamSetupOpen,
    isBroadcasting,
    isWatchingStream,
    lobbyOpen,
  } = useRoom();

  const [universeFilter, setUniverseFilter] = useState<string>('Todos');
  const [statusFilter, setStatusFilter] = useState<StatusFilterId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOrder>('order');
  const [podiumOpen, setPodiumOpen] = useState(false);
  const [feedOpen, setFeedOpen] = useState(false);
  const [hostPanelExpanded, setHostPanelExpanded] = useState(true);

  const hasActiveFilters =
    universeFilter !== 'Todos' ||
    statusFilter !== 'all' ||
    searchQuery.trim().length > 0 ||
    sortBy !== 'order';

  const handleClearFilters = useCallback(() => {
    setUniverseFilter('Todos');
    setStatusFilter('all');
    setSearchQuery('');
    setSortBy('order');
  }, []);

  const handleOpenPodium = useCallback(() => setPodiumOpen(true), []);
  const handleToggleFeed = useCallback(() => setFeedOpen((v) => !v), []);
  const handleToggleHostPanel = useCallback(() => setHostPanelExpanded((v) => !v), []);

  const filteredMovies = useMemo(() => {
    if (!room) return [];
    const normalizedSearch = searchQuery.trim().toLowerCase();

    const list = room.movies.filter((m) => {
      if (universeFilter !== 'Todos' && m.universe !== universeFilter) return false;
      const isWatched = Boolean(room.watched[m.id]);
      if (statusFilter === 'watched' && !isWatched) return false;
      if (statusFilter === 'pending' && isWatched) return false;
      if (normalizedSearch) {
        const hay = `${m.title} ${m.shortTitle} ${m.universe} ${m.description}`.toLowerCase();
        if (!hay.includes(normalizedSearch)) return false;
      }
      return true;
    });

    if (sortBy === 'order') {
      return list;
    }

    return [...list].sort((a, b) => {
      if (sortBy === 'runtime_asc') {
        return getMovieMinutes(a, room.lokiMode) - getMovieMinutes(b, room.lokiMode);
      }
      if (sortBy === 'runtime_desc') {
        return getMovieMinutes(b, room.lokiMode) - getMovieMinutes(a, room.lokiMode);
      }
      const avgA = computeAverageRating(room.reviews[a.id]).average;
      const avgB = computeAverageRating(room.reviews[b.id]).average;
      return avgB - avgA;
    });
  }, [room, universeFilter, statusFilter, searchQuery, sortBy]);

  const shouldMountStreamPanel = Boolean(
    streamSetupOpen || streamState?.active || isBroadcasting || isWatchingStream
  );

  return (
    <div className="min-h-screen flex flex-col">
      {bootstrapping ? (
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="rounded-2xl glass-panel border border-rose-500/35 px-6 py-5 text-center space-y-2">
            <div className="w-6 h-6 rounded-full border-2 border-crimson-400 border-t-transparent animate-spin mx-auto" />
            <p className="text-xs text-zinc-300 uppercase tracking-widest font-semibold">
              Conectando à Sala Secret Wars...
            </p>
          </div>
        </main>
      ) : room ? (
        <main className="flex-1 max-w-7xl w-full mx-auto px-3.5 sm:px-6 lg:px-8 py-4 sm:py-7">
          <TopRoomBar
            onOpenPodium={handleOpenPodium}
            onToggleFeed={handleToggleFeed}
            hostPanelExpanded={hostPanelExpanded}
            onToggleHostPanel={handleToggleHostPanel}
          />
          <HostPanel expanded={hostPanelExpanded} />
          {shouldMountStreamPanel && (
            <Suspense fallback={null}>
              <LiveStreamPanel />
            </Suspense>
          )}
          <WatchPartyBar />
          <HeroSection />
          <ProgressDashboard />
          <VotingBanner />
          <FloatingReactions />
          <FilterBar
            universeFilter={universeFilter}
            onUniverseChange={setUniverseFilter}
            statusFilter={statusFilter}
            onStatusChange={setStatusFilter}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            sortBy={sortBy}
            onSortChange={setSortBy}
            shownCount={filteredMovies.length}
            totalCount={room.movies.length}
            hasActiveFilters={hasActiveFilters}
            onClearFilters={handleClearFilters}
          />

          {viewMode === 'slides' ? (
            <Suspense
              fallback={
                <div className="rounded-3xl glass-panel border border-rose-500/25 p-10 text-center text-xs text-zinc-400">
                  Carregando apresentação...
                </div>
              }
            >
              <SlidesView movies={filteredMovies} />
            </Suspense>
          ) : filteredMovies.length === 0 ? (
            <div className="rounded-2xl glass-panel border border-zinc-800 p-8 text-center space-y-3">
              <p className="text-sm text-zinc-400">
                Nenhum título corresponde aos filtros selecionados.
              </p>
              <button
                type="button"
                onClick={handleClearFilters}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-crimson-400 text-white text-xs font-bold uppercase tracking-wider transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Limpar filtros
              </button>
            </div>
          ) : (
            <section
              aria-label="Lista de Filmes da Maratona"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4"
            >
              {filteredMovies.map((movie) => (
                <MovieCard key={movie.id} movie={movie} />
              ))}
            </section>
          )}
        </main>
      ) : (
        <main className="flex-1" />
      )}

      <footer className="mt-10 border-t border-zinc-800/80 py-5 px-4 text-center text-xs text-zinc-500 space-y-1">
        <p>
          Maratona Vingadores: Secret Wars • Sala Colaborativa ao Vivo
        </p>
        <p>
          Pôsteres oficiais fornecidos via{' '}
          <a
            href="https://www.themoviedb.org/"
            target="_blank"
            rel="noreferrer"
            className="text-rose-400 hover:underline"
          >
            TMDB (The Movie Database)
          </a>
          . Este produto utiliza imagens do TMDB, mas não é endossado ou certificado pelo TMDB.
        </p>
      </footer>

      {lobbyOpen && <LobbyModal />}
      {activeReviewMovieId && (
        <Suspense fallback={null}>
          <ReviewModal />
        </Suspense>
      )}
      {podiumOpen && (
        <Suspense fallback={null}>
          <PodiumModal open={podiumOpen} onClose={() => setPodiumOpen(false)} />
        </Suspense>
      )}
      {feedOpen && (
        <Suspense fallback={null}>
          <ActivityFeedDrawer open={feedOpen} onClose={() => setFeedOpen(false)} />
        </Suspense>
      )}
      <ToastStack />
    </div>
  );
}

export function App() {
  return (
    <RoomProvider>
      <WatchlistAppShell />
    </RoomProvider>
  );
}
