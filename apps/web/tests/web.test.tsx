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

    vi.unstubAllGlobals();
  });
});
