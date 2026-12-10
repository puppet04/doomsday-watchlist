import { useMemo, useState } from 'react';
import {
  computeAverageRating,
  getMovieMinutes,
  type StatusFilterId,
} from '@doomsday/shared';
import { ToastStack } from './components/ui/ToastStack';
import { TopRoomBar } from './features/header/TopRoomBar';
import { HostPanel } from './features/host/HostPanel';
import { LobbyModal } from './features/lobby/LobbyModal';
import { FilterBar, type SortOrder } from './features/marathon/FilterBar';
import { HeroSection } from './features/marathon/HeroSection';
import { MovieCard } from './features/marathon/MovieCard';
import { ProgressDashboard } from './features/marathon/ProgressDashboard';
import { SlidesView } from './features/marathon/SlidesView';
import { ActivityFeedDrawer } from './features/reviews/ActivityFeedDrawer';
import { PodiumModal } from './features/reviews/PodiumModal';
import { ReviewModal } from './features/reviews/ReviewModal';
import { VotingBanner } from './features/voting/VotingBanner';
import { FloatingReactions } from './features/watch-party/FloatingReactions';
import { LiveStreamPanel } from './features/watch-party/LiveStreamPanel';
import { WatchPartyBar } from './features/watch-party/WatchPartyBar';
import { RoomProvider, useRoom } from './store/RoomContext';

function WatchlistAppShell() {
  const { bootstrapping, room, viewMode } = useRoom();

  const [universeFilter, setUniverseFilter] = useState<string>('Todos');
  const [statusFilter, setStatusFilter] = useState<StatusFilterId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOrder>('order');
  const [podiumOpen, setPodiumOpen] = useState(false);
  const [feedOpen, setFeedOpen] = useState(false);
  const [hostPanelExpanded, setHostPanelExpanded] = useState(true);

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

  return (
    <div className="min-h-screen flex flex-col">
      {bootstrapping ? (
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="rounded-2xl glass-panel border border-emerald-500/30 px-6 py-5 text-center space-y-2">
            <div className="w-6 h-6 rounded-full border-2 border-doom-400 border-t-transparent animate-spin mx-auto" />
            <p className="text-xs text-slate-300 uppercase tracking-widest font-semibold">
              Conectando à Sala Doomsday...
            </p>
          </div>
        </main>
      ) : room ? (
        <main className="flex-1 max-w-7xl w-full mx-auto px-3.5 sm:px-6 lg:px-8 py-4 sm:py-7">
          <TopRoomBar
            onOpenPodium={() => setPodiumOpen(true)}
            onToggleFeed={() => setFeedOpen((v) => !v)}
            hostPanelExpanded={hostPanelExpanded}
            onToggleHostPanel={() => setHostPanelExpanded((v) => !v)}
          />
          <HostPanel expanded={hostPanelExpanded} />
          <LiveStreamPanel />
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
          />

          {viewMode === 'slides' ? (
            <SlidesView movies={filteredMovies} />
          ) : filteredMovies.length === 0 ? (
            <div className="rounded-2xl glass-panel border border-slate-800 p-8 text-center text-sm text-slate-400">
              Nenhum título corresponde aos filtros selecionados.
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

      <footer className="mt-10 border-t border-slate-800/80 py-5 px-4 text-center text-xs text-slate-500 space-y-1">
        <p>
          Maratona Vingadores: Doomsday • Sala Colaborativa ao Vivo
        </p>
        <p>
          Pôsteres oficiais fornecidos via{' '}
          <a
            href="https://www.themoviedb.org/"
            target="_blank"
            rel="noreferrer"
            className="text-emerald-400 hover:underline"
          >
            TMDB (The Movie Database)
          </a>
          . Este produto utiliza imagens do TMDB, mas não é endossado ou certificado pelo TMDB.
        </p>
      </footer>

      <LobbyModal />
      <ReviewModal />
      <PodiumModal open={podiumOpen} onClose={() => setPodiumOpen(false)} />
      <ActivityFeedDrawer open={feedOpen} onClose={() => setFeedOpen(false)} />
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
