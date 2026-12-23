import {
  SafeHttpUrlSchema,
  type CatalogSearchResult,
  type MediaType,
} from '@doomsday/shared';
import { searchTmdbTitles } from './tmdbService.js';

export interface ParsedSearchInput {
  kind: 'text' | 'imdbId' | 'letterboxd' | 'tmdb';
  query: string;
  imdbId?: string;
  tmdbId?: number;
  mediaType?: MediaType;
  yearHint?: string;
}

const CACHE_TTL_MS = 5 * 60_000;
const CACHE_MAX_ENTRIES = 100;
const MAX_EXTERNAL_RESPONSE_BYTES = 512 * 1024;
const WIKIDATA_TIMEOUT_MS = 2_500;
const searchCache = new Map<string, { expiresAt: number; results: CatalogSearchResult[] }>();

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

async function readJsonWithLimit<T>(res: Response, maxBytes = MAX_EXTERNAL_RESPONSE_BYTES): Promise<T | null> {
  const contentLength = res.headers.get('content-length');
  if (contentLength) {
    const parsedLength = Number.parseInt(contentLength, 10);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      return null;
    }
  }
  const reader = res.body?.getReader();
  if (!reader) {
    const text = await res.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) return null;
    return JSON.parse(text) as T;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const merged = Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)));
  return JSON.parse(merged.toString('utf8')) as T;
}

export function parseSearchQueryInput(raw: string): ParsedSearchInput {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { kind: 'text', query: '' };
  }

  // Bare IMDb ID (e.g. tt21357150)
  if (/^tt\d{6,10}$/i.test(trimmed)) {
    const imdbId = trimmed.toLowerCase();
    return { kind: 'imdbId', query: imdbId, imdbId };
  }

  // Try URL-based parsing for Letterboxd, IMDb, or TMDB links (never fetched directly to prevent SSRF)
  let parsedUrl: URL | null = null;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      parsedUrl = new URL(trimmed);
    } catch {
      parsedUrl = null;
    }
  } else if (/^(?:www\.)?(?:letterboxd\.com|imdb\.com|themoviedb\.org)\//i.test(trimmed)) {
    try {
      parsedUrl = new URL(`https://${trimmed}`);
    } catch {
      parsedUrl = null;
    }
  }

  if (parsedUrl) {
    const host = parsedUrl.hostname.toLowerCase().replace(/^www\./, '');
    const pathname = parsedUrl.pathname;

    // Letterboxd: https://letterboxd.com/film/avengers-doomsday/
    if (host === 'letterboxd.com' || host.endsWith('.letterboxd.com')) {
      const match = pathname.match(/\/film\/([^/]+)/i);
      if (match?.[1]) {
        const rawSlug = safeDecodeURIComponent(match[1]).toLowerCase();
        const yearMatch = rawSlug.match(/^(.+)-((?:19|20)\d{2})$/);
        const slugPart = yearMatch?.[1] ?? rawSlug;
        const yearHint = yearMatch?.[2];
        const query = slugPart.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
        if (query) {
          return {
            kind: 'letterboxd',
            query,
            ...(yearHint ? { yearHint } : {}),
          };
        }
      }
    }

    // IMDb: https://www.imdb.com/title/tt21357150/
    if (host === 'imdb.com' || host.endsWith('.imdb.com') || host === 'm.imdb.com') {
      const match = pathname.match(/\/title\/(tt\d{6,10})/i);
      if (match?.[1]) {
        const imdbId = match[1].toLowerCase();
        return { kind: 'imdbId', query: imdbId, imdbId };
      }
    }

    // TMDB: https://www.themoviedb.org/movie/1003596-avengers-doomsday
    if (host === 'themoviedb.org' || host.endsWith('.themoviedb.org')) {
      const match = pathname.match(/\/(movie|tv)\/(\d+)(?:-([^/]+))?/i);
      if (match?.[1] && match?.[2]) {
        const mediaType: MediaType = match[1].toLowerCase() === 'tv' ? 'tv' : 'movie';
        const tmdbId = Number.parseInt(match[2], 10);
        const slug = match[3]
          ? safeDecodeURIComponent(match[3]).replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim()
          : '';
        return {
          kind: 'tmdb',
          query: slug || String(tmdbId),
          mediaType,
          ...(Number.isFinite(tmdbId) && tmdbId > 0 ? { tmdbId } : {}),
        };
      }
    }
  }

  return { kind: 'text', query: trimmed };
}

function sanitizePosterUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  let candidate = raw.trim();
  if (candidate.startsWith('http://static.tvmaze.com/')) {
    candidate = `https://${candidate.slice('http://'.length)}`;
  }
  if (candidate.includes('m.media-amazon.com/images/') && /\._V1_\.(jpg|jpeg|png)$/i.test(candidate)) {
    candidate = candidate.replace(/\._V1_\.(jpg|jpeg|png)$/i, '._V1_UX500_.$1');
  }
  const parsed = SafeHttpUrlSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

function stripHtmlTags(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function clampMinutes(raw: number | null | undefined): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  const rounded = Math.round(raw);
  if (rounded <= 0 || rounded > 2000) return null;
  return rounded;
}

function normalizeTitleKey(title: string, year: string): string {
  const norm = title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return `${norm}:${year.slice(0, 4)}`;
}

interface ImdbSuggestItem {
  id?: string;
  l?: string;
  y?: number;
  q?: string;
  qid?: string;
  s?: string;
  i?: { imageUrl?: string };
}

function mapImdbMediaType(item: ImdbSuggestItem): MediaType | null {
  const qid = (item.qid ?? '').toLowerCase();
  const q = (item.q ?? '').toLowerCase();
  if (qid === 'videogame' || qid === 'podcastseries' || qid === 'musicvideo') return null;
  if (q.includes('game') || q.includes('podcast')) return null;
  if (
    qid === 'tvseries' ||
    qid === 'tvminiseries' ||
    qid === 'tvshort' ||
    q.includes('tv series') ||
    q.includes('mini-series')
  ) {
    return 'tv';
  }
  return 'movie';
}

async function fetchImdbSuggestions(query: string): Promise<CatalogSearchResult[]> {
  if (!query.trim()) return [];
  const url = `https://v3.sg.media-imdb.com/suggestion/x/${encodeURIComponent(query)}.json`;
  const res = await fetch(url, {
    headers: { accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(6_000),
  });
  if (!res.ok) return [];

  const json = await readJsonWithLimit<{ d?: ImdbSuggestItem[] }>(res);
  if (!json) return [];
  const items = Array.isArray(json.d) ? json.d : [];
  const out: CatalogSearchResult[] = [];

  for (const item of items) {
    const id = typeof item.id === 'string' ? item.id.trim().toLowerCase() : '';
    if (!/^tt\d+$/.test(id)) continue;
    const mediaType = mapImdbMediaType(item);
    if (!mediaType) continue;
    const title = typeof item.l === 'string' ? item.l.trim() : '';
    if (!title) continue;
    const year =
      typeof item.y === 'number' && Number.isFinite(item.y) ? String(item.y) : '';
    const overview = typeof item.s === 'string' && item.s.trim() ? `Elenco: ${item.s.trim()}` : '';
    out.push({
      id: `imdb-${id}`,
      title,
      originalTitle: title,
      year,
      minutes: null,
      posterUrl: sanitizePosterUrl(item.i?.imageUrl),
      overview,
      mediaType,
      source: 'imdb',
      imdbId: id,
    });
    if (out.length >= 10) break;
  }

  return out;
}

interface TvMazeSearchItem {
  show?: {
    id?: number;
    name?: string;
    premiered?: string | null;
    averageRuntime?: number | null;
    runtime?: number | null;
    summary?: string | null;
    image?: { medium?: string | null; original?: string | null } | null;
    externals?: { imdb?: string | null } | null;
  };
}

async function fetchTvMazeShows(query: string): Promise<CatalogSearchResult[]> {
  if (!query.trim()) return [];
  const url = `https://api.tvmaze.com/search/shows?q=${encodeURIComponent(query)}`;
  const res = await fetch(url, {
    headers: { accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(6_000),
  });
  if (!res.ok) return [];

  const rows = await readJsonWithLimit<TvMazeSearchItem[]>(res);
  if (!Array.isArray(rows)) return [];
  const out: CatalogSearchResult[] = [];

  for (const row of rows) {
    const show = row.show;
    if (!show || !show.id || !show.name) continue;
    const imdbId =
      typeof show.externals?.imdb === 'string' && /^tt\d+$/i.test(show.externals.imdb.trim())
        ? show.externals.imdb.trim().toLowerCase()
        : null;
    const year =
      typeof show.premiered === 'string' && show.premiered.length >= 4
        ? show.premiered.slice(0, 4)
        : '';
    const overview = stripHtmlTags(show.summary).slice(0, 260);
    out.push({
      id: `tvmaze-${show.id}`,
      title: show.name.trim(),
      originalTitle: show.name.trim(),
      year,
      minutes: clampMinutes(show.averageRuntime ?? show.runtime ?? null),
      posterUrl: sanitizePosterUrl(show.image?.medium ?? show.image?.original ?? null),
      overview,
      mediaType: 'tv',
      source: 'tvmaze',
      ...(imdbId ? { imdbId } : {}),
    });
    if (out.length >= 6) break;
  }

  return out;
}

interface WikidataEnrichment {
  ptTitle?: string;
  ptDescription?: string;
  durationMinutes?: number;
}

async function fetchWikidataEnrichment(
  imdbIds: string[]
): Promise<Map<string, WikidataEnrichment>> {
  const result = new Map<string, WikidataEnrichment>();
  const validIds = imdbIds
    .filter((id) => /^tt\d{6,10}$/.test(id))
    .slice(0, 8);
  if (validIds.length === 0) return result;

  const valuesClause = validIds.map((id) => `"${id}"`).join(' ');
  const sparql = `
SELECT ?imdbId ?duration ?itemLabel ?itemDescription WHERE {
  VALUES ?imdbId { ${valuesClause} }
  ?item wdt:P345 ?imdbId .
  OPTIONAL { ?item wdt:P2047 ?duration . }
  OPTIONAL {
    ?item rdfs:label ?itemLabel .
    FILTER(LANG(?itemLabel) IN ("pt-br", "pt"))
  }
  OPTIONAL {
    ?item schema:description ?itemDescription .
    FILTER(LANG(?itemDescription) IN ("pt-br", "pt"))
  }
}
LIMIT 30`;

  const url = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`;
  const res = await fetch(url, {
    headers: {
      accept: 'application/sparql-results+json',
      'user-agent': 'SecretWarsWatchlist/1.0 (https://github.com/puppet04/doomsday-watchlist)',
    },
    redirect: 'error',
    signal: AbortSignal.timeout(WIKIDATA_TIMEOUT_MS),
  });
  if (!res.ok) return result;

  const data = await readJsonWithLimit<{
    results?: {
      bindings?: Array<{
        imdbId?: { value?: string };
        duration?: { value?: string };
        itemLabel?: { value?: string; 'xml:lang'?: string };
        itemDescription?: { value?: string; 'xml:lang'?: string };
      }>;
    };
  }>(res);
  if (!data) return result;

  for (const row of data.results?.bindings ?? []) {
    const id = row.imdbId?.value?.trim().toLowerCase();
    if (!id || !/^tt\d+$/.test(id)) continue;
    const existing = result.get(id) ?? {};

    const durRaw = row.duration?.value;
    if (durRaw && existing.durationMinutes === undefined) {
      const parsedDur = Number.parseFloat(durRaw);
      const clamped = clampMinutes(parsedDur);
      if (clamped !== null) {
        existing.durationMinutes = clamped;
      }
    }

    const labelVal = row.itemLabel?.value?.trim();
    const labelLang = row.itemLabel?.['xml:lang']?.toLowerCase();
    if (labelVal && (!existing.ptTitle || labelLang === 'pt-br')) {
      existing.ptTitle = labelVal;
    }

    const descVal = row.itemDescription?.value?.trim();
    const descLang = row.itemDescription?.['xml:lang']?.toLowerCase();
    if (descVal && (!existing.ptDescription || descLang === 'pt-br')) {
      existing.ptDescription = descVal;
    }

    result.set(id, existing);
  }

  return result;
}

export async function searchCatalogTitles(
  rawQuery: string,
  tmdbApiKey?: string
): Promise<CatalogSearchResult[]> {
  const parsed = parseSearchQueryInput(rawQuery);
  if (!parsed.query) return [];

  const cacheKey = `${parsed.kind}:${parsed.imdbId ?? ''}:${parsed.tmdbId ?? ''}:${parsed.query.toLowerCase()}:${tmdbApiKey ? 'tmdb' : 'free'}`;
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.results.map((r) => ({ ...r }));
  }

  const tasks: Array<Promise<CatalogSearchResult[]>> = [];

  if (tmdbApiKey && tmdbApiKey.trim().length > 0) {
    tasks.push(
      searchTmdbTitles(parsed.query, tmdbApiKey)
        .then((items) =>
          items.map((item) => ({
            id: `tmdb-${item.mediaType}-${item.tmdbId}`,
            title: item.title,
            originalTitle: item.title,
            year: item.year,
            minutes: null,
            posterUrl: sanitizePosterUrl(item.posterUrl),
            overview: item.overview,
            mediaType: item.mediaType,
            source: 'tmdb' as const,
            tmdbId: item.tmdbId,
          }))
        )
        .catch(() => [])
    );
  }

  tasks.push(fetchImdbSuggestions(parsed.imdbId ?? parsed.query).catch(() => []));

  if (parsed.kind !== 'imdbId') {
    tasks.push(fetchTvMazeShows(parsed.query).catch(() => []));
  }

  const settled = await Promise.all(tasks);
  const combined: CatalogSearchResult[] = [];
  for (const list of settled) {
    combined.push(...list);
  }

  // Deduplicate keeping highest-priority result (TMDB -> IMDb -> TVMaze)
  const seenImdbIds = new Set<string>();
  const seenTitleYear = new Set<string>();
  const deduped: CatalogSearchResult[] = [];

  for (const item of combined) {
    const imdbKey = item.imdbId?.toLowerCase();
    const tyKey = normalizeTitleKey(item.title, item.year);
    if (imdbKey && seenImdbIds.has(imdbKey)) {
      continue;
    }
    if (!imdbKey && seenTitleYear.has(tyKey)) {
      continue;
    }
    if (imdbKey && seenTitleYear.has(tyKey) && item.source !== 'tmdb') {
      continue;
    }
    if (imdbKey) seenImdbIds.add(imdbKey);
    seenTitleYear.add(tyKey);
    deduped.push(item);
    if (deduped.length >= 10) break;
  }

  // Prioritize exact yearHint match if Letterboxd URL had a year suffix
  if (parsed.yearHint) {
    deduped.sort((a, b) => {
      const aMatch = a.year === parsed.yearHint ? 0 : 1;
      const bMatch = b.year === parsed.yearHint ? 0 : 1;
      return aMatch - bMatch;
    });
  }

  // Best-effort Wikidata enrichment for runtime + pt-BR title/description
  const imdbIdsToEnrich = deduped
    .map((item) => item.imdbId)
    .filter((id): id is string => typeof id === 'string' && /^tt\d+$/.test(id));

  let enrichedResults = deduped;
  if (imdbIdsToEnrich.length > 0) {
    try {
      const wikiMap = await fetchWikidataEnrichment(imdbIdsToEnrich);
      enrichedResults = deduped.map((item) => {
        if (!item.imdbId) return item;
        const extra = wikiMap.get(item.imdbId);
        if (!extra) return item;
        const nextTitle =
          item.source !== 'tmdb' && extra.ptTitle ? extra.ptTitle : item.title;
        const nextOverview =
          item.overview.startsWith('Elenco:') && extra.ptDescription
            ? `${extra.ptDescription} — ${item.overview}`
            : item.overview || extra.ptDescription || '';
        return {
          ...item,
          title: nextTitle,
          minutes: item.minutes ?? extra.durationMinutes ?? null,
          overview: nextOverview.slice(0, 320),
        };
      });
    } catch {
      // gracefully ignore enrichment errors
    }
  }

  if (searchCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = searchCache.keys().next().value;
    if (oldestKey !== undefined) {
      searchCache.delete(oldestKey);
    }
  }
  searchCache.set(cacheKey, {
    expiresAt: Date.now() + CACHE_TTL_MS,
    results: enrichedResults,
  });

  return enrichedResults;
}
