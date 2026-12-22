import {
  DEFAULT_TARGET_DATE,
  DOOMSDAY_CATALOG,
  LOKI_EPISODES,
  computeAverageRating,
  computeVoteStats,
  sanitizeRoomForExport,
  type CustomMovieInput,
  type LokiMode,
  type MovieItem,
  type Participant,
  type PodiumMovie,
  type PodiumResponse,
  type RoomBackupPayload,
  type RoomSnapshot,
  type UniverseAverage,
} from '@doomsday/shared';

const SOLO_STORAGE_KEY = 'doomsday_solo_room_v1';
const SOLO_ACTIVE_KEY = 'doomsday_solo_active_v1';
const SOLO_USER_ID = 'solo-local-host';

export function isSoloModeSavedActive(): boolean {
  try {
    return localStorage.getItem(SOLO_ACTIVE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSoloModeSavedActive(active: boolean): void {
  try {
    if (active) {
      localStorage.setItem(SOLO_ACTIVE_KEY, '1');
    } else {
      localStorage.removeItem(SOLO_ACTIVE_KEY);
    }
  } catch {
    // ignore
  }
}

export function createInitialSoloSnapshot(nickname = 'Modo Solo'): RoomSnapshot {
  const now = Date.now();
  const lokiEpisodes: Record<string, boolean> = {};
  for (const ep of LOKI_EPISODES) {
    lokiEpisodes[ep.id] = false;
  }

  return {
    code: 'SOLO-616',
    version: 1,
    createdAt: now,
    updatedAt: now,
    settings: {
      title: 'Maratona Vingadores: Secret Wars (Modo Solo)',
      lockProgress: false,
      blindVoting: false,
      targetDate: DEFAULT_TARGET_DATE,
    },
    lokiMode: 'full',
    lokiEpisodes,
    movies: DOOMSDAY_CATALOG.map((m) => ({ ...m })),
    watched: {},
    seenBefore: {},
    voting: {
      status: 'closed',
      blind: false,
      totalVotes: 0,
      votedParticipantIds: [],
      votedParticipantNames: [],
      myVotedMovieId: null,
      winnerMovieId: null,
      tiedMovieIds: [],
      tallies: [],
    },
    watchSession: null,
    spotlight: {
      active: false,
      movieId: null,
      hostParticipantId: null,
      updatedAt: now,
    },
    reviews: {},
    participants: [
      {
        id: SOLO_USER_ID,
        nickname,
        avatarColor: '#e11d48',
        isHost: true,
        online: true,
        lastSeenAt: now,
      },
    ],
    activity: [
      {
        id: 'solo-init',
        type: 'room_created',
        actorName: nickname,
        summary: 'Modo Solo local iniciado no navegador.',
        movieId: null,
        createdAt: now,
      },
    ],
  };
}

export function loadSoloSnapshot(): RoomSnapshot {
  try {
    const raw = localStorage.getItem(SOLO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as RoomSnapshot;
      if (parsed && Array.isArray(parsed.movies) && parsed.movies.length > 0) {
        let changed = false;
        let next = parsed;
        if (next.settings?.title === 'Maratona Vingadores: Doomsday (Modo Solo)') {
          next = {
            ...next,
            settings: {
              ...next.settings,
              title: 'Maratona Vingadores: Secret Wars (Modo Solo)',
            },
          };
          changed = true;
        }
        if (next.settings?.targetDate === '2026-12-18T00:00:00-03:00') {
          next = {
            ...next,
            settings: {
              ...next.settings,
              targetDate: DEFAULT_TARGET_DATE,
            },
          };
          changed = true;
        }
        const doomsday = DOOMSDAY_CATALOG.find((m) => m.id === '14');
        const has13 = next.movies.some((m) => m.id === '13');
        const has14 = next.movies.some((m) => m.id === '14');
        if (doomsday && has13 && !has14) {
          const idx13 = next.movies.findIndex((m) => m.id === '13');
          const nextMovies = [...next.movies];
          nextMovies.splice(idx13 + 1, 0, { ...doomsday });
          next = {
            ...next,
            version: (next.version ?? 1) + 1,
            movies: nextMovies,
          };
          changed = true;
        }
        if (changed) {
          saveSoloSnapshot(next);
        }
        return next;
      }
    }
  } catch {
    // fallback to fresh snapshot
  }
  const initial = createInitialSoloSnapshot();
  saveSoloSnapshot(initial);
  return initial;
}

export function saveSoloSnapshot(room: RoomSnapshot): void {
  try {
    localStorage.setItem(SOLO_STORAGE_KEY, JSON.stringify(room));
  } catch {
    // ignore storage errors
  }
}

export function getSoloMe(room: RoomSnapshot): Participant {
  return (
    room.participants[0] ?? {
      id: SOLO_USER_ID,
      nickname: 'Modo Solo',
      avatarColor: '#e11d48',
      isHost: true,
      online: true,
      lastSeenAt: Date.now(),
    }
  );
}

export function recomputeSoloVoting(room: RoomSnapshot, myVoteId: string | null): RoomSnapshot {
  const me = getSoloMe(room);
  const voteList = myVoteId
    ? [{ participantId: me.id, movieId: myVoteId, nickname: me.nickname }]
    : [];
  const stats = computeVoteStats(room.movies, room.watched, voteList);
  const tallies = stats.ranked.map((item) => ({
    movieId: item.movieId,
    count: item.count,
    voterIds: item.voterIds,
    voterNames: item.voters,
  }));
  return {
    ...room,
    voting: {
      ...room.voting,
      totalVotes: stats.totalActiveVotes,
      votedParticipantIds: stats.allVoterIds,
      votedParticipantNames: stats.allVoters,
      myVotedMovieId:
        myVoteId && !room.watched[myVoteId] && room.movies.some((m) => m.id === myVoteId)
          ? myVoteId
          : null,
      tallies,
    },
  };
}

export function addSoloCustomMovie(room: RoomSnapshot, input: CustomMovieInput): RoomSnapshot {
  const nextOrder = String(room.movies.length + 1).padStart(2, '0');
  const movie: MovieItem = {
    id: `custom-${Date.now().toString(36)}`,
    order: nextOrder,
    title: input.title,
    shortTitle: (input.shortTitle ?? input.title).toUpperCase().slice(0, 60),
    year: String(input.year),
    minutes: input.minutes,
    isCustom: true,
    universe: input.universe,
    description: input.description ?? '',
    posterUrl: input.posterUrl ?? null,
    palette: { from: '#4c0519', via: '#160e11', to: '#070506', accent: '#e11d48' },
    icon: input.icon ?? 'custom',
  };
  return {
    ...room,
    version: room.version + 1,
    updatedAt: Date.now(),
    movies: [...room.movies, movie],
  };
}

export function setSoloLoki(
  room: RoomSnapshot,
  patch: { mode?: LokiMode; episodeToggle?: { id: string; watched: boolean } }
): RoomSnapshot {
  const nextEpisodes = { ...room.lokiEpisodes };
  if (patch.episodeToggle) {
    nextEpisodes[patch.episodeToggle.id] = patch.episodeToggle.watched;
  }
  return {
    ...room,
    version: room.version + 1,
    updatedAt: Date.now(),
    lokiMode: patch.mode ?? room.lokiMode,
    lokiEpisodes: nextEpisodes,
  };
}

export function computeSoloPodium(room: RoomSnapshot): PodiumResponse {
  const rankedMovies: PodiumMovie[] = [];
  const universeAcc = new Map<string, { sum: number; count: number; movies: Set<string> }>();

  for (const movie of room.movies) {
    const list = room.reviews[movie.id] ?? [];
    if (list.length === 0) continue;
    const avg = computeAverageRating(list);
    rankedMovies.push({
      movieId: movie.id,
      title: movie.title,
      shortTitle: movie.shortTitle,
      universe: movie.universe,
      posterUrl: movie.posterUrl,
      averageRating: avg.average,
      reviewCount: list.length,
      ratingStdDev: 0,
    });
    const acc = universeAcc.get(movie.universe) ?? { sum: 0, count: 0, movies: new Set() };
    acc.movies.add(movie.id);
    for (const r of list) {
      acc.sum += r.stars;
      acc.count += 1;
    }
    universeAcc.set(movie.universe, acc);
  }

  rankedMovies.sort((a, b) => b.averageRating - a.averageRating);
  const universeAverages: UniverseAverage[] = Array.from(universeAcc.entries())
    .map(([universe, acc]) => ({
      universe,
      averageRating: Math.round((acc.sum / acc.count) * 10) / 10,
      reviewCount: acc.count,
      movieCount: acc.movies.size,
    }))
    .sort((a, b) => b.averageRating - a.averageRating);

  return {
    rankedMovies,
    universeAverages,
    awards: {
      favoriteUniverse: universeAverages[0] ?? null,
      mostActiveCritic: null,
      mostDivisiveMovie: null,
    },
  };
}

export function exportSoloBackup(room: RoomSnapshot): RoomBackupPayload {
  return sanitizeRoomForExport(room);
}
