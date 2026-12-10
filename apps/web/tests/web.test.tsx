import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DOOMSDAY_CATALOG } from '@doomsday/shared';
import { MoviePoster } from '../src/components/posters/MoviePoster';
import {
  addSoloCustomMovie,
  computeSoloPodium,
  createInitialSoloSnapshot,
  exportSoloBackup,
  loadSoloSnapshot,
  saveSoloSnapshot,
} from '../src/api/soloStore';
import { App } from '../src/App';

describe('@doomsday/web components & solo engine', () => {
  it('renders TMDB poster image and switches cleanly to inline SVG on load error', () => {
    const movie = DOOMSDAY_CATALOG[0]!;
    const { container } = render(<MoviePoster movie={movie} />);

    const img = screen.getByTestId(`poster-img-${movie.id}`);
    expect(img).toHaveAttribute('src', movie.posterUrl);
    expect(img).toHaveAttribute('alt', movie.title);

    fireEvent.error(img);
    expect(screen.queryByTestId(`poster-img-${movie.id}`)).not.toBeInTheDocument();
    expect(container.querySelector('svg')).toBeInTheDocument();
  });

  it('keeps soloStore persistence, custom movies, podium & sanitized export free of secrets', () => {
    const snap = createInitialSoloSnapshot('SoloTester');
    const updated = addSoloCustomMovie(snap, {
      title: 'Filme Bônus XSS <img src=x onerror=alert(1)>',
      year: '2025',
      minutes: 110,
      universe: 'Terra-616',
      description: '<script>window.__xss=1</script>',
    });
    saveSoloSnapshot(updated);

    const loaded = loadSoloSnapshot();
    expect(loaded.movies).toHaveLength(14);

    const backup = exportSoloBackup(loaded);
    expect(backup.schemaVersion).toBe(1);
    expect(JSON.stringify(backup)).not.toContain('hostPin');

    const podium = computeSoloPodium(loaded);
    expect(podium.rankedMovies).toEqual([]);
  });

  it('degrades cleanly to Lobby and enters Solo/Demo mode when backend is unreachable', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    const soloBtn = await screen.findByRole('button', {
      name: /continuar no modo solo/i,
    });
    expect(soloBtn).toBeInTheDocument();
    fireEvent.click(soloBtn);

    const cards = await screen.findAllByTestId(/^movie-card-/);
    expect(cards).toHaveLength(13);
    expect(screen.getByRole('progressbar')).toBeInTheDocument();

    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('renders HostPanel dark Date/Time picker, Travar Progresso tooltip & LiveStreamPanel P2P/DRM notices', async () => {
    const snap = createInitialSoloSnapshot('HostStreamTester');
    snap.code = 'STRM1';

    localStorage.clear();
    localStorage.setItem('doomsday_last_room_v1', 'STRM1');
    localStorage.setItem(
      'doomsday_session_v1:STRM1',
      JSON.stringify({
        roomCode: 'STRM1',
        token: 'signed-test-token',
        participantId: snap.participants[0]!.id,
        nickname: 'HostStreamTester',
      })
    );

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/health')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            serverTime: Date.now(),
            dbMode: 'sqlite',
            persistent: true,
            ephemeralWarning: false,
            tmdbEnabled: false,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/api/rooms/STRM1/invite')) {
        return new Response(JSON.stringify({ inviteKey: 'abc-invite-123' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/rooms/STRM1')) {
        return new Response(JSON.stringify({ room: snap, serverTime: Date.now() }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    // Open HostPanel Título & Data Alvo -> confirm HTML5 dark date & time pickers (no raw ISO field)
    const metaBtn = await screen.findByRole('button', { name: /título & data alvo/i });
    fireEvent.click(metaBtn);
    const dateInput = screen.getByLabelText(/data da meta/i);
    const timeInput = screen.getByLabelText(/horário \(brasília\)/i);
    expect(dateInput).toHaveAttribute('type', 'date');
    expect(timeInput).toHaveAttribute('type', 'time');
    expect(screen.getByText(/horário de brasília/i)).toBeInTheDocument();

    // Travar Progresso explains itself on hover/tooltip
    const lockLabel = screen.getByText(/travar progresso/i).closest('label');
    expect(lockLabel).toHaveAttribute('title', expect.stringMatching(/apenas o host/i));

    // Open Transmitir Tela -> confirm 6-viewer P2P warning & DRM hardware acceleration notice
    const streamBtn = screen.getByRole('button', { name: /transmitir tela/i });
    fireEvent.click(streamBtn);
    expect(screen.getByText(/máx\. 6 espectadores/i)).toBeInTheDocument();
    expect(screen.getByText(/usar aceleração gráfica quando disponível/i)).toBeInTheDocument();

    localStorage.clear();
    vi.unstubAllGlobals();
  });
});
