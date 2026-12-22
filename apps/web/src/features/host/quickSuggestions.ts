import type { CatalogSearchResult } from '@doomsday/shared';

export interface QuickMovieSuggestion extends CatalogSearchResult {
  universe: string;
  shortTitle: string;
}

export const QUICK_MOVIE_SUGGESTIONS: readonly QuickMovieSuggestion[] = [
  {
    id: 'quick-spider-man-bnd',
    title: 'Homem-Aranha: Um Novo Dia',
    originalTitle: 'Spider-Man: Brand New Day',
    shortTitle: 'UM NOVO DIA',
    year: '2026',
    minutes: 145,
    universe: 'Terra-616',
    mediaType: 'movie',
    source: 'imdb',
    imdbId: 'tt22084616',
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BOWNjYWM3NWItOGE0ZS00MWRjLThiZWEtYjc4ZmNmMmU5ZTVmXkEyXkFqcGc@._V1_UX500_.jpg',
    overview: 'Novo capítulo solo do Peter Parker na Terra-616 após Sem Volta Para Casa.',
  },
  {
    id: 'quick-daredevil-ba',
    title: 'Demolidor: Renascido',
    originalTitle: 'Daredevil: Born Again',
    shortTitle: 'DEMOLIDOR',
    year: '2025',
    minutes: 430,
    universe: 'Terra-616',
    mediaType: 'tv',
    source: 'imdb',
    imdbId: 'tt18923754',
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BNDBkMWRhMzEtM2M0Ny00OGZhLThkZGMtMTY1NWUwZWNhODdiXkEyXkFqcGc@._V1_UX500_.jpg',
    overview: 'Matt Murdock enfrenta Wilson Fisk no retorno do Demolidor ao MCU.',
  },
  {
    id: 'quick-wandavision',
    title: 'WandaVision',
    originalTitle: 'WandaVision',
    shortTitle: 'WANDAVISION',
    year: '2021',
    minutes: 350,
    universe: 'Terra-616',
    mediaType: 'tv',
    source: 'imdb',
    imdbId: 'tt9140560',
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BZTMxMmM1ODItMTZiMS00NjI1LWEwODctMjQ4ZjY4ODliNDI0XkEyXkFqcGc@._V1_UX500_.jpg',
    overview: 'Minissérie essencial que abre a Saga do Multiverso e prepara Doutor Estranho 2.',
  },
  {
    id: 'quick-x2',
    title: 'X-Men 2',
    originalTitle: 'X2: X-Men United',
    shortTitle: 'X-MEN 2',
    year: '2003',
    minutes: 133,
    universe: 'Terra-10005',
    mediaType: 'movie',
    source: 'imdb',
    imdbId: 'tt0290334',
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BNDk0NjYxMzIzOF5BMl5BanBnXkFtZTYwMTc1MjU3._V1_UX500_.jpg',
    overview: 'Clássico da Terra-10005 com os mutantes unindo forças contra Stryker.',
  },
  {
    id: 'quick-gotg-3',
    title: 'Guardiões da Galáxia Vol. 3',
    originalTitle: 'Guardians of the Galaxy Vol. 3',
    shortTitle: 'GUARDIÕES VOL. 3',
    year: '2023',
    minutes: 150,
    universe: 'Terra-616',
    mediaType: 'movie',
    source: 'imdb',
    imdbId: 'tt6791350',
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BOTJhOTMxMmItZmE0Ny00MDc3LWEzOGEtOGFkMzY4MWYyZDQ0XkEyXkFqcGc@._V1_UX500_.jpg',
    overview: 'Despedida da formação original dos Guardiões na Saga do Multiverso.',
  },
  {
    id: 'quick-iron-man',
    title: 'Homem de Ferro',
    originalTitle: 'Iron Man',
    shortTitle: 'HOMEM DE FERRO',
    year: '2008',
    minutes: 126,
    universe: 'Terra-616',
    mediaType: 'movie',
    source: 'imdb',
    imdbId: 'tt0371746',
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BMTczNTI2ODUwOF5BMl5BanBnXkFtZTcwMTU0NTIzMw@@._V1_UX500_.jpg',
    overview: 'Onde tudo começou: a origem de Tony Stark na Terra-616.',
  },
];

export function filterQuickSuggestions(query: string): CatalogSearchResult[] {
  const norm = query
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (!norm) return [...QUICK_MOVIE_SUGGESTIONS];
  return QUICK_MOVIE_SUGGESTIONS.filter((item) => {
    const haystack = `${item.title} ${item.originalTitle ?? ''} ${item.year} ${item.overview} ${item.imdbId ?? ''}`
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    return haystack.includes(norm);
  });
}
