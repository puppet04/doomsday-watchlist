import type { LokiEpisode, MovieItem } from './schemas.js';

export const DEFAULT_TARGET_DATE = '2027-12-17T00:00:00-03:00' as const;
export const DEFAULT_ROOM_CODE = 'SECRET-616' as const;

export const CURATED_UNIVERSES = [
  'Terra-616',
  'Terra-10005',
  'Terra-828',
  'Multiverso / AVT',
] as const;

export type CuratedUniverse = (typeof CURATED_UNIVERSES)[number];

export const UNIVERSE_FILTERS = ['Todos', ...CURATED_UNIVERSES] as const;
export type UniverseFilter = (typeof UNIVERSE_FILTERS)[number];

export const STATUS_FILTERS = [
  { id: 'all', label: 'Todos' },
  { id: 'pending', label: 'Pendentes' },
  { id: 'watched', label: 'Assistidos' },
] as const;

export type StatusFilterOption = (typeof STATUS_FILTERS)[number];
export type StatusFilterId = StatusFilterOption['id'];

export const REACTION_EMOJIS = ['🔥', '🤯', '😂', '😭', '👏', '🍿', '💚'] as const;
export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];

export const AVATAR_COLORS = [
  '#e11d48',
  '#fb7185',
  '#38bdf8',
  '#818cf8',
  '#f43f5e',
  '#a78bfa',
  '#2dd4bf',
  '#e2e8f0',
] as const;
export type AvatarColor = (typeof AVATAR_COLORS)[number];

export const POSTER_ICONS = [
  'xmen',
  'xmen-time',
  'infinity',
  'avengers',
  'loki',
  'rings',
  'spider',
  'strange',
  'wakanda',
  'dpw',
  'cap',
  'thunderbolts',
  'f4',
  'custom',
] as const;
export type PosterIcon = (typeof POSTER_ICONS)[number];

/**
 * All 12 episodes of Loki Seasons 1 & 2.
 * The 5 key episodes preserve the exact prototype titles (`isKey: true`);
 * the 7 additional episodes carry verified official pt-BR titles.
 * Individual `minutes` reflect TMDB episode runtimes for informational display;
 * marathon progress math normalizes proportionally to Loki's 580m (full) / 240m (short) budget.
 */
export const LOKI_EPISODES: readonly LokiEpisode[] = [
  {
    id: 'T1E01',
    season: 1,
    episode: 1,
    title: 'Glorioso Propósito',
    label: 'T1E01 — Glorioso Propósito',
    minutes: 53,
    isKey: true,
  },
  {
    id: 'T1E02',
    season: 1,
    episode: 2,
    title: 'A Variante',
    label: 'T1E02 — A Variante',
    minutes: 56,
    isKey: false,
  },
  {
    id: 'T1E03',
    season: 1,
    episode: 3,
    title: 'Lamentis',
    label: 'T1E03 — Lamentis',
    minutes: 44,
    isKey: false,
  },
  {
    id: 'T1E04',
    season: 1,
    episode: 4,
    title: 'O Evento Nexus',
    label: 'T1E04 — O Evento Nexus',
    minutes: 50,
    isKey: false,
  },
  {
    id: 'T1E05',
    season: 1,
    episode: 5,
    title: 'Jornada ao Mistério',
    label: 'T1E05 — Jornada ao Mistério',
    minutes: 51,
    isKey: false,
  },
  {
    id: 'T1E06',
    season: 1,
    episode: 6,
    title: 'Para Todo o Sempre. Sempre.',
    label: 'T1E06 — Para Todo o Sempre. Sempre.',
    minutes: 48,
    isKey: true,
  },
  {
    id: 'T2E01',
    season: 2,
    episode: 1,
    title: 'Ouroboros',
    label: 'T2E01 — Ouroboros',
    minutes: 48,
    isKey: false,
  },
  {
    id: 'T2E02',
    season: 2,
    episode: 2,
    title: 'Quem é Brad',
    label: 'T2E02 — Quem é Brad',
    minutes: 52,
    isKey: false,
  },
  {
    id: 'T2E03',
    season: 2,
    episode: 3,
    title: '1893',
    label: 'T2E03 — 1893',
    minutes: 56,
    isKey: false,
  },
  {
    id: 'T2E04',
    season: 2,
    episode: 4,
    title: 'Coração da AVT',
    label: 'T2E04 — Coração da AVT',
    minutes: 51,
    isKey: true,
  },
  {
    id: 'T2E05',
    season: 2,
    episode: 5,
    title: 'Ciência/Ficção',
    label: 'T2E05 — Ciência/Ficção',
    minutes: 47,
    isKey: true,
  },
  {
    id: 'T2E06',
    season: 2,
    episode: 6,
    title: 'Propósito Glorioso',
    label: 'T2E06 — Propósito Glorioso',
    minutes: 59,
    isKey: true,
  },
] as const;

export const LOKI_KEY_EPISODES: readonly LokiEpisode[] = LOKI_EPISODES.filter(
  (episode) => episode.isKey
);

/**
 * Curated 14-title marathon catalog preparing for Avengers: Secret Wars.
 * Total duration: 2,350 min (39h 10min) in full Loki mode; 2,010 min (33h 30min) in short mode.
 * All 14 TMDB poster URLs are live-verified, visually inspected, official spoiler-free posters.
 */
export const DOOMSDAY_CATALOG: readonly MovieItem[] = [
  {
    id: '1',
    order: '01',
    title: 'X-Men: O Filme',
    shortTitle: 'X-MEN',
    year: '2000',
    minutes: 104,
    isCustom: false,
    universe: 'Terra-10005',
    description:
      'Porta de entrada dos mutantes clássicos que retornam em Doomsday.',
    tmdbId: 36657,
    mediaType: 'movie',
    posterUrl: 'https://image.tmdb.org/t/p/w500/eTAK1gU8vTaHt0W9I6PFYQsdhKP.jpg',
    palette: {
      from: '#0f172a',
      via: '#1e293b',
      to: '#050706',
      accent: '#38bdf8',
    },
    icon: 'xmen',
  },
  {
    id: '2',
    order: '02',
    title: 'X-Men: Dias de Um Futuro Esquecido',
    shortTitle: 'DIAS DE UM FUTURO ESQUECIDO',
    year: '2014',
    minutes: 132,
    isCustom: false,
    universe: 'Terra-10005',
    description:
      'Conecta gerações de X-Men e estabelece alterações de linha do tempo mutante.',
    tmdbId: 127585,
    mediaType: 'movie',
    posterUrl: 'https://image.tmdb.org/t/p/w500/cAGrjXVQoNyqHgxPoXr68JGqmp0.jpg',
    palette: {
      from: '#1e1b4b',
      via: '#312e81',
      to: '#050706',
      accent: '#818cf8',
    },
    icon: 'xmen-time',
  },
  {
    id: '3',
    order: '03',
    title: 'Vingadores: Guerra Infinita',
    shortTitle: 'GUERRA INFINITA',
    year: '2018',
    minutes: 149,
    isCustom: false,
    universe: 'Terra-616',
    description:
      'Base emocional e narrativa da Saga do Infinito antes da virada do multiverso.',
    tmdbId: 299536,
    mediaType: 'movie',
    posterUrl: 'https://image.tmdb.org/t/p/w500/A4kvp7vY1BDLrrQIagRCffLKj1t.jpg',
    palette: {
      from: '#2e1065',
      via: '#4c1d95',
      to: '#050706',
      accent: '#fde047',
    },
    icon: 'infinity',
  },
  {
    id: '4',
    order: '04',
    title: 'Vingadores: Ultimato',
    shortTitle: 'ULTIMATO',
    year: '2019',
    minutes: 181,
    isCustom: false,
    universe: 'Terra-616',
    description:
      'Recomendado pelos Irmãos Russo; viagens no tempo criam a brecha do multiverso.',
    tmdbId: 299534,
    mediaType: 'movie',
    posterUrl: 'https://image.tmdb.org/t/p/w500/q6725aR8Zs4IwGMXzZT8aC8lh41.jpg',
    palette: {
      from: '#1e1b4b',
      via: '#3b0764',
      to: '#050706',
      accent: '#c084fc',
    },
    icon: 'avengers',
  },
  {
    id: '5',
    order: '05',
    title: 'Loki — Temporadas 1 e 2',
    shortTitle: 'LOKI T1 & T2',
    year: '2021–2023',
    minutes: 580,
    shortMinutes: 240,
    isLoki: true,
    isCustom: false,
    universe: 'Multiverso / AVT',
    description:
      'Pilar da Saga do Multiverso; explica AVT, ramificações e o destino de Loki antes de Doomsday.',
    tmdbId: 84958,
    mediaType: 'tv',
    posterUrl: 'https://image.tmdb.org/t/p/w500/kEl2t3OhXc3Zb9FBh1AuYzRTgZp.jpg',
    palette: {
      from: '#022c22',
      via: '#065f46',
      to: '#050706',
      accent: '#00e676',
    },
    icon: 'loki',
  },
  {
    id: '6',
    order: '06',
    title: 'Shang-Chi e a Lenda dos Dez Anéis',
    shortTitle: 'SHANG-CHI',
    year: '2021',
    minutes: 132,
    isCustom: false,
    universe: 'Terra-616',
    description:
      'Apresenta Shang-Chi e o sinal misterioso dos Dez Anéis ligado a outras dimensões.',
    tmdbId: 566525,
    mediaType: 'movie',
    posterUrl: 'https://image.tmdb.org/t/p/w500/d3wNegI8XJF8Kto6KhlqPicBRAp.jpg',
    palette: {
      from: '#450a0a',
      via: '#7f1d1d',
      to: '#050706',
      accent: '#fbbf24',
    },
    icon: 'rings',
  },
  {
    id: '7',
    order: '07',
    title: 'Homem-Aranha: Sem Volta Para Casa',
    shortTitle: 'SEM VOLTA PARA CASA',
    year: '2021',
    minutes: 148,
    isCustom: false,
    universe: 'Terra-616',
    description:
      'Mostra o primeiro grande rasgo no multiverso e o novo status quo do Peter Parker.',
    tmdbId: 634649,
    mediaType: 'movie',
    posterUrl: 'https://image.tmdb.org/t/p/w500/xaKydnMw6wR1MBAjS5seGPVusbs.jpg',
    palette: {
      from: '#450a0a',
      via: '#172554',
      to: '#050706',
      accent: '#f87171',
    },
    icon: 'spider',
  },
  {
    id: '8',
    order: '08',
    title: 'Doutor Estranho no Multiverso da Loucura',
    shortTitle: 'MULTIVERSO DA LOUCURA',
    year: '2022',
    minutes: 126,
    isCustom: false,
    universe: 'Multiverso / AVT',
    description:
      'Introduz o conceito de Incursões entre universos, motor central de Doomsday.',
    tmdbId: 453395,
    mediaType: 'movie',
    posterUrl: 'https://image.tmdb.org/t/p/w500/7pLIVfovuIf2KQOOvMsKx3Lanrg.jpg',
    palette: {
      from: '#3b0764',
      via: '#701a75',
      to: '#050706',
      accent: '#f43f5e',
    },
    icon: 'strange',
  },
  {
    id: '9',
    order: '09',
    title: 'Pantera Negra: Wakanda Para Sempre',
    shortTitle: 'WAKANDA PARA SEMPRE',
    year: '2022',
    minutes: 161,
    isCustom: false,
    universe: 'Terra-616',
    description:
      'Consolida a nova liderança de Wakanda e Talokan na coalizão da Terra-616.',
    tmdbId: 505642,
    mediaType: 'movie',
    posterUrl: 'https://image.tmdb.org/t/p/w500/6RB4JTvfeT3FVaZtWHySEryA6LV.jpg',
    palette: {
      from: '#1e1b4b',
      via: '#0f172a',
      to: '#050706',
      accent: '#a78bfa',
    },
    icon: 'wakanda',
  },
  {
    id: '10',
    order: '10',
    title: 'Deadpool & Wolverine',
    shortTitle: 'DEADPOOL & WOLVERINE',
    year: '2024',
    minutes: 128,
    isCustom: false,
    universe: 'Terra-10005',
    description:
      'Conecta a AVT diretamente à Terra-10005 e introduz o Gambit.',
    tmdbId: 533535,
    mediaType: 'movie',
    posterUrl: 'https://image.tmdb.org/t/p/w500/8cdWjvZQUExUUTzyp4t6EDMubfO.jpg',
    palette: {
      from: '#7f1d1d',
      via: '#422006',
      to: '#050706',
      accent: '#facc15',
    },
    icon: 'dpw',
  },
  {
    id: '11',
    order: '11',
    title: 'Capitão América: Admirável Mundo Novo',
    shortTitle: 'ADMIRÁVEL MUNDO NOVO',
    year: '2025',
    minutes: 118,
    isCustom: false,
    universe: 'Terra-616',
    description: 'Firma Sam Wilson como líder dos Vingadores em campo.',
    tmdbId: 822119,
    mediaType: 'movie',
    posterUrl: 'https://image.tmdb.org/t/p/w500/5nbSgP8f5LMCI0PwVRRaHJaUmR3.jpg',
    palette: {
      from: '#0c4a6e',
      via: '#1e3a8a',
      to: '#050706',
      accent: '#ef4444',
    },
    icon: 'cap',
  },
  {
    id: '12',
    order: '12',
    title: 'Thunderbolts*',
    shortTitle: 'THUNDERBOLTS*',
    year: '2025',
    minutes: 126,
    isCustom: false,
    universe: 'Terra-616',
    description:
      'Prólogo direto na Terra-616 (14 meses antes de Doomsday); forma os Novos Vingadores.',
    tmdbId: 986056,
    mediaType: 'movie',
    posterUrl: 'https://image.tmdb.org/t/p/w500/eKD2p840nsRXLUR25ciVsNMJgOB.jpg',
    palette: {
      from: '#18181b',
      via: '#27272a',
      to: '#050706',
      accent: '#eab308',
    },
    icon: 'thunderbolts',
  },
  {
    id: '13',
    order: '13',
    title: 'Quarteto Fantástico: Primeiros Passos',
    shortTitle: 'QUARTETO FANTÁSTICO',
    year: '2025',
    minutes: 115,
    isCustom: false,
    universe: 'Terra-828',
    description:
      'Apresenta a equipe da Terra-828 e prepara o terreno para o Doutor Destino.',
    tmdbId: 617126,
    mediaType: 'movie',
    posterUrl: 'https://image.tmdb.org/t/p/w500/hlWOAWRKSno6UxaE0IXDFVvmzTf.jpg',
    palette: {
      from: '#0c4a6e',
      via: '#0369a1',
      to: '#050706',
      accent: '#38bdf8',
    },
    icon: 'f4',
  },
  {
    id: '14',
    order: '14',
    title: 'Vingadores: Doomsday',
    shortTitle: 'DOOMSDAY',
    year: '2026',
    minutes: 150,
    isCustom: false,
    universe: 'Multiverso / AVT',
    description:
      'Confronto multiversal liderado pelo Doutor Destino que prepara o terreno para Guerras Secretas.',
    tmdbId: 1003596,
    mediaType: 'movie',
    posterUrl: 'https://image.tmdb.org/t/p/w500/1zqWkLwC1zLBBBtIWzmkmWeMWnT.jpg',
    palette: {
      from: '#052e16',
      via: '#14532d',
      to: '#070506',
      accent: '#2dd4bf',
    },
    icon: 'avengers',
  },
] as const;
