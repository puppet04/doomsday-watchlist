import type { TmdbSearchResult } from '@doomsday/shared';
import { AppError } from '../errors.js';

interface TmdbApiItem {
  id: number;
  media_type?: string;
  title?: string;
  name?: string;
  release_date?: string;
  first_air_date?: string;
  poster_path?: string | null;
  overview?: string;
}

export async function searchTmdbTitles(
  query: string,
  apiKey: string
): Promise<TmdbSearchResult[]> {
  if (!apiKey || apiKey.trim().length === 0) {
    throw new AppError('TMDB_NOT_CONFIGURED');
  }

  const url = new URL('https://api.themoviedb.org/3/search/multi');
  url.searchParams.set('api_key', apiKey);
  url.searchParams.set('language', 'pt-BR');
  url.searchParams.set('include_adult', 'false');
  url.searchParams.set('query', query);

  const response = await fetch(url, {
    headers: { accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(8_000),
  });

  if (!response.ok) {
    throw new AppError('TMDB_NOT_CONFIGURED', 'Falha ao consultar o TMDB.');
  }

  const contentLength = response.headers.get('content-length');
  if (contentLength && Number.parseInt(contentLength, 10) > 512 * 1024) {
    throw new AppError('TMDB_NOT_CONFIGURED', 'Resposta do TMDB excedeu o limite.');
  }

  const data = (await response.json()) as { results?: TmdbApiItem[] };
  const raw = Array.isArray(data.results) ? data.results : [];

  return raw
    .filter((item) => item.media_type === 'movie' || item.media_type === 'tv')
    .slice(0, 10)
    .map((item) => {
      const dateStr = item.release_date ?? item.first_air_date ?? '';
      const year = dateStr.slice(0, 4);
      const mediaType: 'movie' | 'tv' = item.media_type === 'tv' ? 'tv' : 'movie';
      return {
        tmdbId: item.id,
        title: (item.title ?? item.name ?? 'Título').trim() || 'Título',
        year,
        posterUrl: item.poster_path
          ? `https://image.tmdb.org/t/p/w500${item.poster_path}`
          : null,
        overview: (item.overview ?? '').trim(),
        mediaType,
      };
    });
}
