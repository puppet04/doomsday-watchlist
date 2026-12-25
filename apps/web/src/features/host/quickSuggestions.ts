import type { CatalogSearchResult } from '@doomsday/shared';

export type QuickSuggestionCategory = 'marvel' | 'disney' | 'starwars';

export interface QuickMovieSuggestion extends CatalogSearchResult {
  universe: string;
  shortTitle: string;
  category: QuickSuggestionCategory;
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
    category: 'marvel',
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
    category: 'marvel',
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
    category: 'marvel',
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
    category: 'marvel',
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
    category: 'marvel',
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
    category: 'marvel',
    mediaType: 'movie',
    source: 'imdb',
    imdbId: 'tt0371746',
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BMTczNTI2ODUwOF5BMl5BanBnXkFtZTcwMTU0NTIzMw@@._V1_UX500_.jpg',
    overview: 'Onde tudo começou: a origem de Tony Stark na Terra-616.',
  },
  {
    id: 'quick-lion-king',
    title: 'O Rei Leão',
    originalTitle: 'The Lion King',
    shortTitle: 'O REI LEÃO',
    year: '1994',
    minutes: 88,
    universe: 'Disney / Pixar',
    category: 'disney',
    mediaType: 'movie',
    source: 'imdb',
    imdbId: 'tt0110357',
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BZGRiZDZhZjItM2M3ZC00Y2IyLTk3Y2MtMWY5YjliNDFkZTJlXkEyXkFqcGc@._V1_UX500_.jpg',
    overview: 'Clássico da Disney: a jornada de Simba para assumir seu lugar como rei.',
  },
  {
    id: 'quick-toy-story',
    title: 'Toy Story',
    originalTitle: 'Toy Story',
    shortTitle: 'TOY STORY',
    year: '1995',
    minutes: 81,
    universe: 'Disney / Pixar',
    category: 'disney',
    mediaType: 'movie',
    source: 'imdb',
    imdbId: 'tt0114709',
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BZTA3OWVjOWItNjE1NS00NzZiLWE1MjgtZDZhMWI1ZTlkNzYwXkEyXkFqcGc@._V1_UX500_.jpg',
    overview: 'Woody e Buzz Lightyear no primeiro longa-metragem da Pixar.',
  },
  {
    id: 'quick-incredibles',
    title: 'Os Incríveis',
    originalTitle: 'The Incredibles',
    shortTitle: 'OS INCRÍVEIS',
    year: '2004',
    minutes: 115,
    universe: 'Disney / Pixar',
    category: 'disney',
    mediaType: 'movie',
    source: 'imdb',
    imdbId: 'tt0317705',
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BMTY5OTU0OTc2NV5BMl5BanBnXkFtZTcwMzU4MDcyMQ@@._V1_UX500_.jpg',
    overview: 'Família de super-heróis da Pixar volta à ação para salvar o mundo.',
  },
  {
    id: 'quick-inside-out-2',
    title: 'Divertida Mente 2',
    originalTitle: 'Inside Out 2',
    shortTitle: 'DIVERTIDA MENTE 2',
    year: '2024',
    minutes: 96,
    universe: 'Disney / Pixar',
    category: 'disney',
    mediaType: 'movie',
    source: 'imdb',
    imdbId: 'tt22022452',
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BYWY3MDE2Y2UtOTE3Zi00MGUzLTg2MTItZjE1ZWVkMGVlODRmXkEyXkFqcGc@._V1_UX500_.jpg',
    overview: 'Novas emoções chegam à sala de controle na adolescência de Riley.',
  },
  {
    id: 'quick-ratatouille',
    title: 'Ratatouille',
    originalTitle: 'Ratatouille',
    shortTitle: 'RATATOUILLE',
    year: '2007',
    minutes: 111,
    universe: 'Disney / Pixar',
    category: 'disney',
    mediaType: 'movie',
    source: 'imdb',
    imdbId: 'tt0382932',
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BMTMzODU0NTkxMF5BMl5BanBnXkFtZTcwMjQ4MzMzMw@@._V1_UX500_.jpg',
    overview: 'Remy sonha em se tornar um grande chef em Paris.',
  },
  {
    id: 'quick-sw-revenge-sith',
    title: 'Star Wars: A Vingança dos Sith',
    originalTitle: 'Star Wars: Episode III - Revenge of the Sith',
    shortTitle: 'VINGANÇA DOS SITH',
    year: '2005',
    minutes: 140,
    universe: 'Star Wars',
    category: 'starwars',
    mediaType: 'movie',
    source: 'imdb',
    imdbId: 'tt0121766',
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BNTc4MTc3NTQ5OF5BMl5BanBnXkFtZTcwOTg0NjI4NA@@._V1_UX500_.jpg',
    overview: 'A queda de Anakin Skywalker e a ascensão do Império Galáctico.',
  },
  {
    id: 'quick-mandalorian',
    title: 'The Mandalorian',
    originalTitle: 'The Mandalorian',
    shortTitle: 'MANDALORIAN',
    year: '2019',
    minutes: 480,
    universe: 'Star Wars',
    category: 'starwars',
    mediaType: 'tv',
    source: 'imdb',
    imdbId: 'tt8111088',
    posterUrl:
      'https://m.media-amazon.com/images/M/MV5BNjgxZGM0OWUtZGY1MS00MWRmLTk2N2ItYjQyZTI1OThlZDliXkEyXkFqcGc@._V1_UX500_.jpg',
    overview: 'Din Djarin e Grogu cruzam a orla exterior da galáxia após o Império.',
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
    const haystack = `${item.title} ${item.originalTitle ?? ''} ${item.year} ${item.universe} ${item.overview} ${item.imdbId ?? ''}`
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    return haystack.includes(norm);
  });
}
