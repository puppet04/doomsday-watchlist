import { describe, expect, it } from 'vitest';
import {
  AVATAR_COLORS,
  CURATED_UNIVERSES,
  DEFAULT_ROOM_CODE,
  DEFAULT_TARGET_DATE,
  DOOMSDAY_CATALOG,
  LOKI_EPISODES,
  LOKI_KEY_EPISODES,
  POSTER_ICONS,
  REACTION_EMOJIS,
  STATUS_FILTERS,
  UNIVERSE_FILTERS,
} from '../src/catalog.js';
import { formatDuration, getMovieMinutes } from '../src/runtime.js';
import { CatalogResponseSchema } from '../src/api-contracts.js';
import {
  HexColorSchema,
  IsoDateStringSchema,
  LokiEpisodeSchema,
  MovieItemSchema,
  RoomCodeSchema,
} from '../src/schemas.js';

describe('DOOMSDAY_CATALOG & constants', () => {
  it('contains all 14 curated titles with sequential canonical IDs, orders, unique TMDB IDs, and schema validity', () => {
    expect(DOOMSDAY_CATALOG).toHaveLength(14);

    const ids = DOOMSDAY_CATALOG.map((movie) => movie.id);
    const orders = DOOMSDAY_CATALOG.map((movie) => movie.order);
    const tmdbIds = DOOMSDAY_CATALOG.map((movie) => movie.tmdbId);
    const posterUrls = DOOMSDAY_CATALOG.map((movie) => movie.posterUrl);

    expect(ids).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      '10',
      '11',
      '12',
      '13',
      '14',
    ]);
    expect(orders).toEqual([
      '01',
      '02',
      '03',
      '04',
      '05',
      '06',
      '07',
      '08',
      '09',
      '10',
      '11',
      '12',
      '13',
      '14',
    ]);

    expect(new Set(tmdbIds).size).toBe(14);
    expect(new Set(posterUrls).size).toBe(14);

    for (const movie of DOOMSDAY_CATALOG) {
      expect(() => MovieItemSchema.parse(movie)).not.toThrow();
      expect(movie.isCustom).toBe(false);
      expect(CURATED_UNIVERSES).toContain(movie.universe);
      expect(movie.posterUrl).toMatch(
        /^https:\/\/image\.tmdb\.org\/t\/p\/w500\/[A-Za-z0-9]+\.jpg$/
      );
      expect(movie.tmdbId).toBeGreaterThan(0);
    }
  });

  it('preserves exact prototype titles, runtimes, TMDB IDs, and spoiler-free posters', () => {
    const expectedSummary = [
      ['1', 'X-Men: O Filme', '2000', 104, 36657, 'movie'],
      ['2', 'X-Men: Dias de Um Futuro Esquecido', '2014', 132, 127585, 'movie'],
      ['3', 'Vingadores: Guerra Infinita', '2018', 149, 299536, 'movie'],
      ['4', 'Vingadores: Ultimato', '2019', 181, 299534, 'movie'],
      ['5', 'Loki — Temporadas 1 e 2', '2021–2023', 580, 84958, 'tv'],
      ['6', 'Shang-Chi e a Lenda dos Dez Anéis', '2021', 132, 566525, 'movie'],
      ['7', 'Homem-Aranha: Sem Volta Para Casa', '2021', 148, 634649, 'movie'],
      ['8', 'Doutor Estranho no Multiverso da Loucura', '2022', 126, 453395, 'movie'],
      ['9', 'Pantera Negra: Wakanda Para Sempre', '2022', 161, 505642, 'movie'],
      ['10', 'Deadpool & Wolverine', '2024', 128, 533535, 'movie'],
      ['11', 'Capitão América: Admirável Mundo Novo', '2025', 118, 822119, 'movie'],
      ['12', 'Thunderbolts*', '2025', 126, 986056, 'movie'],
      ['13', 'Quarteto Fantástico: Primeiros Passos', '2025', 115, 617126, 'movie'],
      ['14', 'Vingadores: Doomsday', '2026', 150, 1003596, 'movie'],
    ] as const;

    for (let i = 0; i < expectedSummary.length; i += 1) {
      const [id, title, year, minutes, tmdbId, mediaType] = expectedSummary[i];
      const item = DOOMSDAY_CATALOG[i];
      expect(item.id).toBe(id);
      expect(item.title).toBe(title);
      expect(item.year).toBe(year);
      expect(item.minutes).toBe(minutes);
      expect(item.tmdbId).toBe(tmdbId);
      expect(item.mediaType).toBe(mediaType);
    }

    const loki = DOOMSDAY_CATALOG.find((movie) => movie.id === '5');
    expect(loki?.isLoki).toBe(true);
    expect(loki?.shortMinutes).toBe(240);

    // Ensure spoiler poster for Thunderbolts* is never used
    const thunderbolts = DOOMSDAY_CATALOG.find((movie) => movie.id === '12');
    expect(thunderbolts?.posterUrl).not.toContain('3cME244QKWg5mAvcsmthmtx7VR1');
    expect(thunderbolts?.posterUrl).toBe(
      'https://image.tmdb.org/t/p/w500/eKD2p840nsRXLUR25ciVsNMJgOB.jpg'
    );
  });

  it('matches locked marathon runtime totals: 39h 10min (full) and 33h 30min (short)', () => {
    const fullTotal = DOOMSDAY_CATALOG.reduce(
      (sum, movie) => sum + getMovieMinutes(movie, 'full'),
      0
    );
    const shortTotal = DOOMSDAY_CATALOG.reduce(
      (sum, movie) => sum + getMovieMinutes(movie, 'short'),
      0
    );

    expect(fullTotal).toBe(2350);
    expect(formatDuration(fullTotal)).toBe('39h 10min');
    expect(shortTotal).toBe(2010);
    expect(formatDuration(shortTotal)).toBe('33h 30min');
  });

  it('defines all 12 Loki episodes with exact 5 prototype key episodes', () => {
    expect(LOKI_EPISODES).toHaveLength(12);
    expect(LOKI_KEY_EPISODES).toHaveLength(5);

    const episodeIds = LOKI_EPISODES.map((ep) => ep.id);
    expect(episodeIds).toEqual([
      'T1E01',
      'T1E02',
      'T1E03',
      'T1E04',
      'T1E05',
      'T1E06',
      'T2E01',
      'T2E02',
      'T2E03',
      'T2E04',
      'T2E05',
      'T2E06',
    ]);

    for (const episode of LOKI_EPISODES) {
      expect(() => LokiEpisodeSchema.parse(episode)).not.toThrow();
      expect(episode.label).toBe(`${episode.id} — ${episode.title}`);
    }

    expect(LOKI_EPISODES.filter((ep) => ep.season === 1)).toHaveLength(6);
    expect(LOKI_EPISODES.filter((ep) => ep.season === 2)).toHaveLength(6);

    expect(
      LOKI_KEY_EPISODES.map((ep) => ({ id: ep.id, title: ep.title }))
    ).toEqual([
      { id: 'T1E01', title: 'Glorioso Propósito' },
      { id: 'T1E06', title: 'Para Todo o Sempre. Sempre.' },
      { id: 'T2E04', title: 'Coração da AVT' },
      { id: 'T2E05', title: 'Ciência/Ficção' },
      { id: 'T2E06', title: 'Propósito Glorioso' },
    ]);
  });

  it('exports valid UI filter, color, emoji, date, and catalog response constants', () => {
    expect(DEFAULT_TARGET_DATE).toBe('2027-12-17T00:00:00-03:00');
    expect(() => IsoDateStringSchema.parse(DEFAULT_TARGET_DATE)).not.toThrow();
    expect(() => RoomCodeSchema.parse(DEFAULT_ROOM_CODE)).not.toThrow();

    expect(UNIVERSE_FILTERS).toEqual(['Todos', ...CURATED_UNIVERSES]);
    expect(STATUS_FILTERS.map((f) => f.id)).toEqual([
      'all',
      'pending',
      'watched',
    ]);
    expect(REACTION_EMOJIS).toEqual(['🔥', '🤯', '😂', '😭', '👏', '🍿', '💚']);
    expect(POSTER_ICONS).toHaveLength(14);
    for (const color of AVATAR_COLORS) {
      expect(() => HexColorSchema.parse(color)).not.toThrow();
    }

    expect(() =>
      CatalogResponseSchema.parse({
        movies: [...DOOMSDAY_CATALOG],
        lokiEpisodes: [...LOKI_EPISODES],
        defaultTargetDate: DEFAULT_TARGET_DATE,
      })
    ).not.toThrow();
  });
});
