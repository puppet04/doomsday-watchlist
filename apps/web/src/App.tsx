import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import {
  CURATED_UNIVERSES,
  computeAverageRating,
  computeMovieWatchers,
  getMovieMinutes,
  type MovieWatcher,
  type StatusFilterId,
} from '@doomsday/shared';
import { RotateCcw } from 'lucide-react';
import { ToastStack } from './components/ui/ToastStack';
import { TopRoomBar } from './features/header/TopRoomBar';
import { LobbyModal } from './features/lobby/LobbyModal';
import { FilterBar, type CatalogTab, type SortOrder } from './features/marathon/FilterBar';
import { HeroSection } from './features/marathon/HeroSection';
import { MovieCard } from './features/marathon/MovieCard';
import { ProgressDashboard } from './features/marathon/ProgressDashboard';
import { VotingBanner } from './features/voting/VotingBanner';
import { FloatingReactions } from './features/watch-party/FloatingReactions';
import { usePageVisible } from './hooks/usePageVisible';
import { RoomProvider, useRoom } from './store/RoomContext';

const EMPTY_WATCHERS: readonly MovieWatcher[] = [];

const UNIVERSE_ORDER = [
  'Multiverso / AVT',
  'Terra-616',
  'Terra-10005',
  'Terra-828',
  'Marvel',
  'Disney / Pixar',
  'Star Wars',
] as const;

const WatchPartyBar = lazy(() =>
  import('./features/watch-party/WatchPartyBar').then((m) => ({
    default: m.WatchPartyBar,
  }))
);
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
const CustomMovieModal = lazy(() =>
  import('./features/host/CustomMovieModal').then((m) => ({
    default: m.CustomMovieModal,
  }))
);
const HostPanel = lazy(() =>
  import('./features/host/HostPanel').then((m) => ({
    default: m.HostPanel,
  }))
);

function WatchlistAppShell() {
  const {
    bootstrapping,
    room,
    me,
    tiebreakAnimation,
    viewMode,
    activeReviewMovieId,
    setActiveReviewMovieId,
    streamState,
    streamSetupOpen,
    isBroadcasting,
    isWatchingStream,
    lobbyOpen,
    toggleWatched,
    toggleSeenBefore,
    castVote,
    removeVote,
    startWatchSession,
    deleteMovie,
  } = useRoom();
  const pageVisible = usePageVisible();

  const [catalogTab, setCatalogTab] = useState<CatalogTab>('all');
  const [universeFilter, setUniverseFilter] = useState<string>('Todos');
  const [statusFilter, setStatusFilter] = useState<StatusFilterId>('all');
  const [selectedWatcherId, setSelectedWatcherId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOrder>('order');
  const [podiumOpen, setPodiumOpen] = useState(false);
  const [feedOpen, setFeedOpen] = useState(false);
  const [addMovieOpen, setAddMovieOpen] = useState(false);
  const [hostPanelExpanded, setHostPanelExpanded] = useState(true);
  const [showCatalogDuringStream, setShowCatalogDuringStream] = useState(false);

  const isLiveStreamActive = isBroadcasting || isWatchingStream;

  useEffect(() => {
    if (!isLiveStreamActive) {
      setShowCatalogDuringStream(false);
    }
  }, [isLiveStreamActive]);

  const hasActiveFilters =
    catalogTab !== 'all' ||
    universeFilter !== 'Todos' ||
    statusFilter !== 'all' ||
    selectedWatcherId !== null ||
    searchQuery.trim().length > 0 ||
    sortBy !== 'order';

  const handleClearFilters = useCallback(() => {
    setCatalogTab('all');
    setUniverseFilter('Todos');
    setStatusFilter('all');
    setSelectedWatcherId(null);
    setSearchQuery('');
    setSortBy('order');
  }, []);

  const handleOpenPodium = useCallback(() => setPodiumOpen(true), []);
  const handleClosePodium = useCallback(() => setPodiumOpen(false), []);
  const handleToggleFeed = useCallback(() => setFeedOpen((v) => !v), []);
  const handleCloseFeed = useCallback(() => setFeedOpen(false), []);
  const handleToggleHostPanel = useCallback(() => setHostPanelExpanded((v) => !v), []);
  const handleOpenAddMovie = useCallback(() => setAddMovieOpen(true), []);
  const handleCloseAddMovie = useCallback(() => setAddMovieOpen(false), []);
  const handleClearWatcher = useCallback(() => setSelectedWatcherId(null), []);
  const handleMovieAdded = useCallback(() => {
    setCatalogTab((prev) => (prev === 'avengers' ? 'custom' : prev));
  }, []);

  const movies = room?.movies;
  const participants = room?.participants;
  const watched = room?.watched;
  const seenBefore = room?.seenBefore;
  const reviewsMap = room?.reviews;
  const voting = room?.voting;
  const lokiMode = room?.lokiMode ?? 'full';

  const { curatedCount, customCount } = useMemo(() => {
    if (!movies) return { curatedCount: 0, customCount: 0 };
    let curated = 0;
    let custom = 0;
    for (const m of movies) {
      if (m.isCustom) custom += 1;
      else curated += 1;
    }
    return { curatedCount: curated, customCount: custom };
  }, [movies]);

  const tabMovies = useMemo(() => {
    if (!movies) return [];
    if (catalogTab === 'avengers') return movies.filter((m) => !m.isCustom);
    if (catalogTab === 'custom') return movies.filter((m) => Boolean(m.isCustom));
    return movies;
  }, [movies, catalogTab]);

  const handleCatalogTabChange = useCallback(
    (nextTab: CatalogTab) => {
      if (nextTab === 'all') {
        if (universeFilter !== 'Todos') {
          setUniverseFilter('Todos');
        }
        if (catalogTab === 'all' && universeFilter === 'Todos' && statusFilter !== 'all') {
          setStatusFilter('all');
        }
      } else if (universeFilter !== 'Todos' && movies) {
        const nextList =
          nextTab === 'avengers'
            ? movies.filter((m) => !m.isCustom)
            : movies.filter((m) => Boolean(m.isCustom));
        if (!nextList.some((m) => m.universe === universeFilter)) {
          setUniverseFilter('Todos');
        }
      }
      setCatalogTab(nextTab);
    },
    [catalogTab, movies, statusFilter, universeFilter]
  );

  const availableUniverses = useMemo(() => {
    if (!movies) return ['Todos', ...CURATED_UNIVERSES];
    const present = new Set(tabMovies.map((m) => m.universe));
    const ordered: string[] = ['Todos'];
    for (const u of UNIVERSE_ORDER) {
      if (present.has(u)) {
        ordered.push(u);
        present.delete(u);
      }
    }
    for (const u of Array.from(present).sort((a, b) => a.localeCompare(b, 'pt-BR'))) {
      ordered.push(u);
    }
    return ordered;
  }, [movies, tabMovies]);

  const selectedWatcherName = useMemo(() => {
    if (!participants || !selectedWatcherId) return null;
    return participants.find((p) => p.id === selectedWatcherId)?.nickname ?? null;
  }, [participants, selectedWatcherId]);

  const watchersByMovie = useMemo(() => {
    const map: Record<string, ReturnType<typeof computeMovieWatchers>> = {};
    if (!movies || !participants || !watched || !seenBefore) return map;
    for (const m of movies) {
      map[m.id] = computeMovieWatchers(m.id, participants, watched, seenBefore);
    }
    return map;
  }, [movies, participants, watched, seenBefore]);

  const ratingsByMovie = useMemo(() => {
    const map: Record<string, { average: number; count: number }> = {};
    if (!movies || !reviewsMap) return map;
    for (const m of movies) {
      map[m.id] = computeAverageRating(reviewsMap[m.id]);
    }
    return map;
  }, [movies, reviewsMap]);

  const filteredMovies = useMemo(() => {
    if (!watched || !seenBefore) return [];
    const normalizedSearch = searchQuery.trim().toLowerCase();

    const list = tabMovies.filter((m) => {
      if (universeFilter !== 'Todos' && m.universe !== universeFilter) return false;
      const isWatched = Boolean(watched[m.id]);
      if (statusFilter === 'watched' && !isWatched) return false;
      if (statusFilter === 'pending' && isWatched) return false;
      if (selectedWatcherId) {
        const seenList = seenBefore[m.id] ?? [];
        const markedBy = watched[m.id]?.byParticipantId === selectedWatcherId;
        if (!seenList.includes(selectedWatcherId) && !markedBy) return false;
      }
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
        return getMovieMinutes(a, lokiMode) - getMovieMinutes(b, lokiMode);
      }
      if (sortBy === 'runtime_desc') {
        return getMovieMinutes(b, lokiMode) - getMovieMinutes(a, lokiMode);
      }
      const avgA = ratingsByMovie[a.id]?.average ?? 0;
      const avgB = ratingsByMovie[b.id]?.average ?? 0;
      return avgB - avgA;
    });
  }, [
    tabMovies,
    watched,
    seenBefore,
    lokiMode,
    ratingsByMovie,
    universeFilter,
    statusFilter,
    selectedWatcherId,
    searchQuery,
    sortBy,
  ]);

  const { curatedFiltered, customFiltered } = useMemo(() => {
    const curated: typeof filteredMovies = [];
    const custom: typeof filteredMovies = [];
    for (const m of filteredMovies) {
      if (m.isCustom) custom.push(m);
      else curated.push(m);
    }
    return { curatedFiltered: curated, customFiltered: custom };
  }, [filteredMovies]);

  const votingTalliesByMovie = useMemo(() => {
    const map = new Map<string, number>();
    if (!voting) return map;
    if (!voting.blind || voting.status === 'revealed') {
      for (const t of voting.tallies ?? []) {
        map.set(t.movieId, t.count);
      }
    }
    return map;
  }, [voting]);

  const shouldMountStreamPanel = Boolean(
    streamSetupOpen || streamState?.active || isBroadcasting || isWatchingStream
  );
  const shouldRenderCatalog = !isLiveStreamActive || showCatalogDuringStream;

  const renderMovieCard = (movie: (typeof filteredMovies)[number]) => {
    if (!room) return null;
    const seenList = room.seenBefore[movie.id];
    const reviews = room.reviews[movie.id];
    const rating = ratingsByMovie[movie.id];
    const isVotingOpen = room.voting.status === 'open';
    const isLockedForMe = room.settings.lockProgress && !me?.isHost;

    return (
      <MovieCard
        key={movie.id}
        movie={movie}
        watchedEntry={room.watched[movie.id]}
        watchers={watchersByMovie[movie.id] ?? EMPTY_WATCHERS}
        iSawBefore={me && seenList ? seenList.includes(me.id) : false}
        seenCount={seenList ? seenList.length : 0}
        isLockedForMe={isLockedForMe}
        ratingAverage={rating ? rating.average : 0}
        ratingCount={rating ? rating.count : 0}
        reviewCount={reviews ? reviews.length : 0}
        isVotingOpen={isVotingOpen}
        myVote={room.voting.myVotedMovieId === movie.id}
        isWinner={
          room.voting.status === 'revealed' &&
          room.voting.winnerMovieId === movie.id
        }
        isTieHighlight={tiebreakAnimation?.activeMovieId === movie.id}
        tallyCount={votingTalliesByMovie.get(movie.id) ?? 0}
        isHost={Boolean(me?.isHost)}
        lokiMode={room.lokiMode}
        onToggleWatched={toggleWatched}
        onToggleSeenBefore={toggleSeenBefore}
        onCastVote={castVote}
        onRemoveVote={removeVote}
        onStartWatchSession={startWatchSession}
        onDeleteMovie={deleteMovie}
        onOpenReview={setActiveReviewMovieId}
      />
    );
  };

  const shellClasses = [
    'min-h-screen flex flex-col',
    isLiveStreamActive ? 'stream-eco-mode' : '',
    !pageVisible ? 'tab-hidden-eco' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={shellClasses}>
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
          {me?.isHost && hostPanelExpanded && (
            <Suspense fallback={null}>
              <HostPanel expanded={hostPanelExpanded} />
            </Suspense>
          )}
          {shouldMountStreamPanel && (
            <Suspense fallback={null}>
              <LiveStreamPanel />
            </Suspense>
          )}
          {room.watchSession && (
            <Suspense fallback={null}>
              <WatchPartyBar hostPanelExpanded={Boolean(me?.isHost && hostPanelExpanded)} />
            </Suspense>
          )}
          <FloatingReactions />

          {isLiveStreamActive && !showCatalogDuringStream ? (
            <div
              data-testid="stream-eco-catalog-banner"
              className="mb-6 rounded-2xl glass-panel border border-rose-500/25 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3"
            >
              <p className="text-xs text-zinc-300">
                <strong className="text-rose-200">Modo economia ativo</strong> — catálogo pausado
                durante a transmissão para economizar RAM e CPU.
              </p>
              <button
                type="button"
                onClick={() => setShowCatalogDuringStream(true)}
                className="px-3.5 py-1.5 rounded-xl bg-obsidian-950 hover:bg-obsidian-700 border border-rose-500/40 text-rose-200 text-xs font-semibold transition cursor-pointer shrink-0"
              >
                Mostrar Catálogo
              </button>
            </div>
          ) : (
            <>
              {isLiveStreamActive && (
                <div className="mb-4 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setShowCatalogDuringStream(false)}
                    className="px-3 py-1.5 rounded-xl bg-obsidian-950 hover:bg-obsidian-700 border border-zinc-700 text-zinc-300 text-xs font-semibold transition cursor-pointer"
                  >
                    Ocultar Catálogo (Economizar RAM/CPU)
                  </button>
                </div>
              )}
              <HeroSection />
              <ProgressDashboard
                selectedWatcherId={selectedWatcherId}
                onSelectWatcher={setSelectedWatcherId}
              />
              <VotingBanner />
              <FilterBar
                catalogTab={catalogTab}
                onCatalogTabChange={handleCatalogTabChange}
                curatedCount={curatedCount}
                customCount={customCount}
                availableUniverses={availableUniverses}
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
                onOpenAddMovie={handleOpenAddMovie}
                selectedWatcherName={selectedWatcherName}
                onClearWatcher={handleClearWatcher}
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
              ) : catalogTab === 'custom' && customCount === 0 ? (
                <div className="rounded-2xl glass-panel border border-rose-500/25 p-8 text-center space-y-3">
                  <p className="text-sm font-semibold text-white">
                    Nenhum título adicionado pela galera ainda.
                  </p>
                  <p className="text-xs text-zinc-400 max-w-md mx-auto">
                    Adicione filmes e séries da Marvel, Disney / Pixar, Star Wars ou qualquer outro
                    título para aparecer nesta aba separada da maratona dos Vingadores.
                  </p>
                  <button
                    type="button"
                    onClick={handleOpenAddMovie}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-crimson-400 text-white text-xs font-bold uppercase tracking-wider transition cursor-pointer"
                  >
                    Adicionar primeiro título
                  </button>
                </div>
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
              ) : shouldRenderCatalog && catalogTab === 'all' && curatedFiltered.length > 0 && customFiltered.length > 0 ? (
                <section aria-label="Lista de Filmes da Watchlist" className="space-y-8">
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-zinc-800/80">
                      <div className="flex items-center gap-2">
                        <h2 className="font-display text-xl sm:text-2xl font-bold uppercase tracking-wide text-white">
                          Maratona Vingadores
                        </h2>
                        <span className="px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/35 text-[11px] font-bold text-rose-200 tabular-nums">
                          {curatedFiltered.length}
                        </span>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                      {curatedFiltered.map(renderMovieCard)}
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-rose-500/30">
                      <div className="flex items-center gap-2">
                        <h2 className="font-display text-xl sm:text-2xl font-bold uppercase tracking-wide text-rose-200">
                          Adicionados pela Galera
                        </h2>
                        <span className="px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/35 text-[11px] font-bold text-rose-200 tabular-nums">
                          {customFiltered.length}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCatalogTabChange('custom')}
                        className="text-xs font-semibold text-rose-300 hover:text-rose-200 underline underline-offset-2 cursor-pointer"
                      >
                        Ver só adicionados
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                      {customFiltered.map(renderMovieCard)}
                    </div>
                  </div>
                </section>
              ) : (
                <section
                  aria-label="Lista de Filmes da Watchlist"
                  className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4"
                >
                  {filteredMovies.map(renderMovieCard)}
                </section>
              )}
            </>
          )}
        </main>
      ) : (
        <main className="flex-1" />
      )}

      <footer className="mt-10 border-t border-zinc-800/80 py-5 px-4 text-center text-xs text-zinc-500 space-y-1">
        <p>Maratona Vingadores: Secret Wars • Watchlist Colaborativa ao Vivo</p>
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
      {addMovieOpen && (
        <Suspense fallback={null}>
          <CustomMovieModal
            open={addMovieOpen}
            onClose={handleCloseAddMovie}
            onAdded={handleMovieAdded}
          />
        </Suspense>
      )}
      {activeReviewMovieId && (
        <Suspense fallback={null}>
          <ReviewModal />
        </Suspense>
      )}
      {podiumOpen && (
        <Suspense fallback={null}>
          <PodiumModal open={podiumOpen} onClose={handleClosePodium} />
        </Suspense>
      )}
      {feedOpen && (
        <Suspense fallback={null}>
          <ActivityFeedDrawer open={feedOpen} onClose={handleCloseFeed} />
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
