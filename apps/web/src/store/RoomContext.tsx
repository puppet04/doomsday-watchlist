import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  computeMarathonStats,
  sanitizeRoomCode,
  type CatalogSearchResult,
  type CustomMovieInput,
  type HealthResponse,
  type LokiMode,
  type Participant,
  type PodiumResponse,
  type ReactionEmoji,
  type Review,
  type RoomBackupPayload,
  type RoomSnapshot,
  type StreamQuality,
  type StreamState,
  type TmdbSearchResult,
  type UpdateSettingsRequest,
  type WsServerEvent,
} from '@doomsday/shared';
import {
  resolveBackendConfig,
  saveCustomApiUrl,
  type BackendEndpointConfig,
} from '../api/config';
import { ApiClientError, HttpClient } from '../api/httpClient';
import {
  addSoloCustomMovie,
  computeSoloPodium,
  createInitialSoloSnapshot,
  exportSoloBackup,
  getSoloMe,
  isSoloModeSavedActive,
  loadSoloSnapshot,
  recomputeSoloVoting,
  saveSoloSnapshot,
  setSoloLoki,
  setSoloModeSavedActive,
} from '../api/soloStore';
import { RoomWsClient, type WsConnectionStatus } from '../api/wsClient';
import {
  WebRtcScreenStreamManager,
  type StreamLiveStats,
  type StreamViewerConnectionState,
} from '../features/watch-party/webrtcStreamManager';

const SESSION_PREFIX = 'doomsday_session_v1:';
const LAST_ROOM_KEY = 'doomsday_last_room_v1';
const RECENT_ROOMS_KEY = 'doomsday_recent_rooms_v1';

interface StoredSession {
  roomCode: string;
  token: string;
  participantId: string;
  nickname: string;
}

export interface RecentRoomItem {
  code: string;
  nickname: string;
  isHost: boolean;
  lastVisitedAt: number;
}

export interface ToastItem {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'warning' | 'error';
}

export interface FloatingReactionItem {
  id: string;
  emoji: ReactionEmoji | string;
  byName: string;
  xPercent: number;
}

export interface PauseRequestNotice {
  byName: string;
  reason?: string;
  at: number;
}

export interface TiebreakAnimationState {
  candidates: string[];
  winnerMovieId: string;
  activeMovieId: string;
  settled: boolean;
}

function readStoredSession(roomCode: string): StoredSession | null {
  try {
    const raw = localStorage.getItem(`${SESSION_PREFIX}${roomCode}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (
      typeof parsed.roomCode === 'string' &&
      typeof parsed.token === 'string' &&
      typeof parsed.participantId === 'string'
    ) {
      return parsed as StoredSession;
    }
  } catch {
    // ignore
  }
  return null;
}

function saveStoredSession(session: StoredSession): void {
  try {
    localStorage.setItem(`${SESSION_PREFIX}${session.roomCode}`, JSON.stringify(session));
    localStorage.setItem(LAST_ROOM_KEY, session.roomCode);
  } catch {
    // ignore
  }
}

function removeStoredSession(roomCode: string): void {
  try {
    localStorage.removeItem(`${SESSION_PREFIX}${roomCode}`);
    if (localStorage.getItem(LAST_ROOM_KEY) === roomCode) {
      localStorage.removeItem(LAST_ROOM_KEY);
    }
  } catch {
    // ignore
  }
}

function clearLastRoom(): void {
  try {
    localStorage.removeItem(LAST_ROOM_KEY);
  } catch {
    // ignore
  }
}

function readRecentRooms(): RecentRoomItem[] {
  try {
    const raw = localStorage.getItem(RECENT_ROOMS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: RecentRoomItem[] = [];
    for (const item of parsed) {
      if (
        item &&
        typeof item === 'object' &&
        typeof item.code === 'string' &&
        typeof item.nickname === 'string' &&
        typeof item.lastVisitedAt === 'number'
      ) {
        const sanitized = sanitizeRoomCode(item.code);
        if (sanitized && readStoredSession(sanitized)) {
          valid.push({
            code: sanitized,
            nickname: item.nickname,
            isHost: Boolean(item.isHost),
            lastVisitedAt: item.lastVisitedAt,
          });
        }
      }
    }
    return valid.sort((a, b) => b.lastVisitedAt - a.lastVisitedAt).slice(0, 15);
  } catch {
    return [];
  }
}

function saveRecentRoomEntry(entry: RecentRoomItem): RecentRoomItem[] {
  const existing = readRecentRooms().filter((r) => r.code !== entry.code);
  const next = [entry, ...existing].slice(0, 15);
  try {
    localStorage.setItem(RECENT_ROOMS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

function removeRecentRoomEntry(code: string): RecentRoomItem[] {
  const sanitized = sanitizeRoomCode(code);
  if (sanitized) {
    removeStoredSession(sanitized);
  }
  const next = readRecentRooms().filter((r) => r.code !== sanitized);
  try {
    localStorage.setItem(RECENT_ROOMS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

function getRoomCodeFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  const paramCode = params.get('sala') ?? params.get('room') ?? '';
  if (paramCode) return sanitizeRoomCode(paramCode);
  const hashCode = window.location.hash.replace(/^#/, '');
  return sanitizeRoomCode(hashCode);
}

function readInviteKeyFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('convite') ?? params.get('invite') ?? '';
  return raw.trim();
}

function stripInviteKeyFromUrl(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('convite') || url.searchParams.has('invite')) {
      url.searchParams.delete('convite');
      url.searchParams.delete('invite');
      window.history.replaceState({}, '', url.toString());
    }
  } catch {
    // ignore
  }
}

function syncRoomCodeToUrl(roomCode: string): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('sala', roomCode);
    url.searchParams.delete('convite');
    url.searchParams.delete('invite');
    window.history.replaceState({}, '', url.toString());
  } catch {
    // ignore
  }
}

function triggerConfetti(isBig = false): void {
  try {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    void import('canvas-confetti')
      .then((mod) =>
        mod.default({
          particleCount: isBig ? 90 : 45,
          spread: isBig ? 85 : 65,
          origin: { y: 0.65 },
          colors: ['#ff2e4c', '#e11d48', '#ffffff', '#e2e8f0'],
        })
      )
      .catch(() => {
        // ignore in headless/jsdom
      });
  } catch {
    // ignore in headless/jsdom
  }
}

interface ToastContextValue {
  toasts: ToastItem[];
}

interface ReactionsContextValue {
  floatingReactions: FloatingReactionItem[];
  reactionsMuted: boolean;
  setReactionsMuted: (muted: boolean) => void;
}

const ToastContext = createContext<ToastContextValue>({ toasts: [] });
const ReactionsContext = createContext<ReactionsContextValue>({
  floatingReactions: [],
  reactionsMuted: false,
  setReactionsMuted: () => {},
});

export function useToasts(): ToastContextValue {
  return useContext(ToastContext);
}

export function useReactions(): ReactionsContextValue {
  return useContext(ReactionsContext);
}

interface RoomContextValue {
  bootstrapping: boolean;
  endpointConfig: BackendEndpointConfig;
  health: HealthResponse | null;
  checkingBackend: boolean;
  wakingBackend: boolean;
  backendReachable: boolean;
  recentRooms: RecentRoomItem[];
  isSoloMode: boolean;
  room: RoomSnapshot | null;
  me: Participant | null;
  token: string | null;
  wsStatus: WsConnectionStatus;
  clockOffsetMs: number;
  reactionsMuted: boolean;
  setReactionsMuted: (muted: boolean) => void;
  pauseRequestNotice: PauseRequestNotice | null;
  dismissPauseRequest: () => void;
  tiebreakAnimation: TiebreakAnimationState | null;
  lobbyOpen: boolean;
  lobbyCancelable: boolean;
  lobbyInitialTab: 'create' | 'join';
  lobbyPrefillCode: string;
  lobbyPrefillInviteKey: string;
  inviteKey: string | null;
  openSwitchRoomModal: () => void;
  closeLobbyModal: () => void;
  viewMode: 'grid' | 'slides';
  setViewMode: (mode: 'grid' | 'slides') => void;
  slideIndex: number;
  setSlideIndex: (index: number) => void;
  jumpToMovieSlide: (movieId: string) => void;
  followingSpotlight: boolean;
  setFollowingSpotlight: (follow: boolean) => void;
  activeReviewMovieId: string | null;
  setActiveReviewMovieId: (movieId: string | null) => void;
  showToast: (message: string, tone?: ToastItem['tone']) => void;
  updateBackendApiUrl: (url: string) => Promise<boolean>;
  removeRecentRoom: (code: string) => void;
  ensureInviteKey: () => Promise<string | null>;
  rotateInviteKey: () => Promise<string | null>;
  retryBackendCheck: () => Promise<boolean>;
  createRoom: (input: {
    code?: string;
    nickname: string;
    hostPin: string;
  }) => Promise<void>;
  joinRoom: (input: {
    code: string;
    nickname: string;
    hostPin?: string;
    inviteKey?: string;
  }) => Promise<void>;
  hasSavedRoomSession: (code: string) => boolean;
  reenterSavedRoom: (code: string) => Promise<boolean>;
  enterSoloMode: (nickname?: string) => void;
  hostAuth: (pin: string) => Promise<void>;
  hostLeave: () => Promise<void>;
  updateSettings: (patch: UpdateSettingsRequest) => Promise<void>;
  toggleWatched: (movieId: string, watched: boolean) => Promise<void>;
  toggleSeenBefore: (movieId: string, seen: boolean) => Promise<void>;
  updateLoki: (patch: {
    mode?: LokiMode;
    episodeToggle?: { id: string; watched: boolean };
  }) => Promise<void>;
  addCustomMovie: (input: CustomMovieInput) => Promise<void>;
  deleteMovie: (movieId: string) => Promise<void>;
  searchTmdb: (query: string) => Promise<TmdbSearchResult[]>;
  searchCatalog: (query: string) => Promise<CatalogSearchResult[]>;
  openVoting: (opts: { blind?: boolean; resetExistingVotes?: boolean }) => Promise<void>;
  revealVoting: () => Promise<void>;
  tiebreakVoting: (
    input: { mode: 'random' } | { mode: 'manual'; movieId: string }
  ) => Promise<void>;
  resetVoting: () => Promise<void>;
  castVote: (movieId: string) => Promise<void>;
  removeVote: () => Promise<void>;
  startWatchSession: (movieId: string) => Promise<void>;
  setWatchReady: (ready: boolean) => Promise<void>;
  startWatchCountdown: (seconds?: 3 | 5) => Promise<void>;
  controlWatchPlayback: (input: {
    action: 'play' | 'pause' | 'seek';
    positionSec?: number;
    reason?: string;
  }) => Promise<void>;
  finishWatchSession: (opts: {
    markWatched?: boolean;
    promptReviews?: boolean;
  }) => Promise<void>;
  sendPauseRequest: (reason?: string) => void;
  sendReaction: (emoji: ReactionEmoji) => void;
  updateSpotlight: (active: boolean, movieId?: string) => Promise<void>;
  upsertReview: (
    movieId: string,
    input: { stars: number; comment?: string; hasSpoilers?: boolean }
  ) => Promise<void>;
  deleteReview: (movieId: string) => Promise<void>;
  fetchPodium: () => Promise<PodiumResponse>;
  exportBackup: () => Promise<RoomBackupPayload>;
  importBackup: (backup: unknown) => Promise<void>;
  streamState: StreamState | null;
  streamSetupOpen: boolean;
  setStreamSetupOpen: (open: boolean) => void;
  isBroadcasting: boolean;
  isWatchingStream: boolean;
  streamViewerStatus: StreamViewerConnectionState;
  localMediaStream: MediaStream | null;
  remoteMediaStream: MediaStream | null;
  startScreenShare: (quality: StreamQuality, captureAudio?: boolean) => Promise<void>;
  switchScreenShare: (quality: StreamQuality, captureAudio?: boolean) => Promise<void>;
  updateScreenShareQuality: (quality: StreamQuality) => Promise<void>;
  getStreamLiveStats: () => Promise<StreamLiveStats | null>;
  stopScreenShare: () => void;
  joinScreenShare: () => void;
  leaveScreenShare: () => void;
}

const RoomContext = createContext<RoomContextValue | null>(null);

export function useRoom(): RoomContextValue {
  const ctx = useContext(RoomContext);
  if (!ctx) {
    throw new Error('useRoom must be used inside RoomProvider');
  }
  return ctx;
}

export function RoomProvider({ children }: { children: ReactNode }) {
  const [endpointConfig, setEndpointConfig] = useState<BackendEndpointConfig>(() =>
    resolveBackendConfig()
  );
  const http = useMemo(() => new HttpClient(endpointConfig.apiBaseUrl), [endpointConfig.apiBaseUrl]);

  const [bootstrapping, setBootstrapping] = useState<boolean>(() => {
    const urlCode = getRoomCodeFromUrl();
    if (urlCode && readStoredSession(urlCode)) return true;
    try {
      const last = localStorage.getItem(LAST_ROOM_KEY) ?? '';
      if (last && readStoredSession(last)) return true;
    } catch {
      // ignore
    }
    return isSoloModeSavedActive();
  });
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [checkingBackend, setCheckingBackend] = useState<boolean>(
    !endpointConfig.isStaticWithoutBackend
  );
  const [wakingBackend, setWakingBackend] = useState(false);
  const [backendReachable, setBackendReachable] = useState(false);
  const [recentRooms, setRecentRooms] = useState<RecentRoomItem[]>(() => readRecentRooms());
  const [inviteKey, setInviteKey] = useState<string | null>(null);
  const [isSoloMode, setIsSoloMode] = useState(false);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [participantId, setParticipantId] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>('disconnected');
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const clockOffsetRef = useRef(0);
  const updateClockOffset = useCallback((nextOffsetMs: number) => {
    if (!Number.isFinite(nextOffsetMs)) return;
    if (Math.abs(nextOffsetMs - clockOffsetRef.current) > 150) {
      clockOffsetRef.current = nextOffsetMs;
      setClockOffsetMs(nextOffsetMs);
    }
  }, []);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [floatingReactions, setFloatingReactions] = useState<FloatingReactionItem[]>([]);
  const [reactionsMuted, setReactionsMuted] = useState(false);
  const [pauseRequestNotice, setPauseRequestNotice] = useState<PauseRequestNotice | null>(null);
  const [tiebreakAnimation, setTiebreakAnimation] = useState<TiebreakAnimationState | null>(null);

  const [lobbyOpen, setLobbyOpen] = useState(!bootstrapping);
  const [lobbyCancelable, setLobbyCancelable] = useState(false);
  const [lobbyInitialTab, setLobbyInitialTab] = useState<'create' | 'join'>(() =>
    getRoomCodeFromUrl() ? 'join' : 'create'
  );
  const [lobbyPrefillCode, setLobbyPrefillCode] = useState(() => getRoomCodeFromUrl());
  const [lobbyPrefillInviteKey, setLobbyPrefillInviteKey] = useState(() => readInviteKeyFromUrl());

  const [viewMode, setViewMode] = useState<'grid' | 'slides'>('grid');
  const [slideIndex, setSlideIndex] = useState(0);
  const [followingSpotlight, setFollowingSpotlight] = useState(true);
  const [activeReviewMovieId, setActiveReviewMovieId] = useState<string | null>(null);

  const [streamState, setStreamState] = useState<StreamState | null>(null);
  const [streamSetupOpen, setStreamSetupOpen] = useState(false);
  const [isWatchingStream, setIsWatchingStream] = useState(false);
  const [streamViewerStatus, setStreamViewerStatus] =
    useState<StreamViewerConnectionState>('idle');
  const [localMediaStream, setLocalMediaStream] = useState<MediaStream | null>(null);
  const [remoteMediaStream, setRemoteMediaStream] = useState<MediaStream | null>(null);

  const wsRef = useRef<RoomWsClient | null>(null);
  const streamManagerRef = useRef<WebRtcScreenStreamManager | null>(null);
  const reactionsMutedRef = useRef(reactionsMuted);
  reactionsMutedRef.current = reactionsMuted;
  const followingSpotlightRef = useRef(followingSpotlight);
  followingSpotlightRef.current = followingSpotlight;
  const participantIdRef = useRef(participantId);
  participantIdRef.current = participantId;
  const roomRef = useRef(room);
  roomRef.current = room;
  const tokenRef = useRef(token);
  tokenRef.current = token;
  const pendingLocalReactionsRef = useRef<Array<{ emoji: string; at: number }>>([]);
  const prevCompleteRef = useRef(false);
  const spotlightQueueRef = useRef<Promise<void>>(Promise.resolve());
  const spotlightSeqRef = useRef(0);

  const me = useMemo(() => {
    if (!room || !participantId) return null;
    return room.participants.find((p) => p.id === participantId) ?? null;
  }, [room, participantId]);

  const isBroadcasting = Boolean(localMediaStream);

  const showToast = useCallback((message: string, tone: ToastItem['tone'] = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismissPauseRequest = useCallback(() => {
    setPauseRequestNotice(null);
  }, []);

  const spawnFloatingReaction = useCallback(
    (emoji: string, byName: string, id: string) => {
      if (reactionsMutedRef.current) return;
      const xPercent = 12 + Math.floor(Math.random() * 76);
      setFloatingReactions((prev) => [...prev.slice(-18), { id, emoji, byName, xPercent }]);
      window.setTimeout(() => {
        setFloatingReactions((prev) => prev.filter((r) => r.id !== id));
      }, 2500);
    },
    []
  );

  const runTiebreakAnimation = useCallback(
    (candidates: string[], winnerMovieId: string) => {
      if (candidates.length === 0) return;
      let step = 0;
      const totalSteps = 14;
      setTiebreakAnimation({
        candidates,
        winnerMovieId,
        activeMovieId: candidates[0]!,
        settled: false,
      });

      const timer = window.setInterval(() => {
        step += 1;
        if (step >= totalSteps) {
          window.clearInterval(timer);
          setTiebreakAnimation({
            candidates,
            winnerMovieId,
            activeMovieId: winnerMovieId,
            settled: true,
          });
          triggerConfetti(false);
          window.setTimeout(() => setTiebreakAnimation(null), 2600);
          return;
        }
        setTiebreakAnimation({
          candidates,
          winnerMovieId,
          activeMovieId: candidates[step % candidates.length]!,
          settled: false,
        });
      }, 150);
    },
    []
  );

  const jumpToMovieSlide = useCallback((movieId: string) => {
    const current = roomRef.current;
    if (!current) return;
    const idx = current.movies.findIndex((m) => m.id === movieId);
    if (idx >= 0) {
      setSlideIndex(idx);
      setViewMode('slides');
    }
  }, []);

  const roomMovies = room?.movies;
  const roomWatched = room?.watched;
  const roomLokiMode = room?.lokiMode;
  const roomLokiEpisodes = room?.lokiEpisodes;
  const roomSpotlight = room?.spotlight;
  const roomParticipants = room?.participants;

  // Celebrate 100% completion
  useEffect(() => {
    if (!roomMovies || !roomWatched || !roomLokiMode || !roomLokiEpisodes) {
      prevCompleteRef.current = false;
      return;
    }
    const stats = computeMarathonStats(
      roomMovies,
      roomWatched,
      roomLokiMode,
      roomLokiEpisodes
    );
    if (stats.isComplete && !prevCompleteRef.current) {
      triggerConfetti(true);
    }
    prevCompleteRef.current = stats.isComplete;
  }, [roomMovies, roomWatched, roomLokiMode, roomLokiEpisodes]);

  // Apply Spotlight automatically for following guests
  useEffect(() => {
    if (!roomSpotlight?.active || !roomSpotlight.movieId || !roomMovies || !roomParticipants) {
      return;
    }
    const currentMe = roomParticipants.find((p) => p.id === participantId);
    if (currentMe?.isHost) return;
    if (!followingSpotlight) return;

    const idx = roomMovies.findIndex((m) => m.id === roomSpotlight.movieId);
    if (idx >= 0) {
      setSlideIndex(idx);
      setViewMode('slides');
    }
  }, [roomSpotlight, roomMovies, roomParticipants, participantId, followingSpotlight]);

  const resyncRoom = useCallback(
    async (roomCode: string, authToken: string) => {
      try {
        const res = await http.getRoom(roomCode, authToken);
        setRoom(res.room);
      } catch {
        // ignore transient resync error
      }
    },
    [http]
  );

  const handleWsEvent = useCallback(
    (event: WsServerEvent) => {
      switch (event.type) {
        case 'room:snapshot': {
          updateClockOffset(event.payload.serverTime - Date.now());
          setRoom(event.payload.room);
          return;
        }
        case 'time:pong': {
          const rtt = Date.now() - event.payload.clientSentAt;
          const approxServerNow = event.payload.serverTime + rtt / 2;
          updateClockOffset(approxServerNow - Date.now());
          return;
        }
        case 'presence:updated': {
          setRoom((prev) =>
            prev ? { ...prev, participants: event.payload.participants } : prev
          );
          return;
        }
        case 'settings:updated': {
          const current = roomRef.current;
          if (current && event.payload.version > current.version + 1 && token) {
            void resyncRoom(current.code, token);
          }
          setRoom((prev) =>
            prev && event.payload.version >= prev.version
              ? {
                  ...prev,
                  version: event.payload.version,
                  settings: event.payload.settings,
                }
              : prev
          );
          return;
        }
        case 'movies:updated': {
          setRoom((prev) =>
            prev && event.payload.version >= prev.version
              ? {
                  ...prev,
                  version: event.payload.version,
                  movies: event.payload.movies,
                }
              : prev
          );
          return;
        }
        case 'progress:updated': {
          setRoom((prev) =>
            prev && event.payload.version >= prev.version
              ? {
                  ...prev,
                  version: event.payload.version,
                  watched: event.payload.watched,
                  lokiMode: event.payload.lokiMode,
                  lokiEpisodes: event.payload.lokiEpisodes,
                  seenBefore: event.payload.seenBefore,
                }
              : prev
          );
          return;
        }
        case 'voting:updated': {
          setRoom((prev) => {
            if (!prev) return prev;
            if (
              prev.voting.status !== 'revealed' &&
              event.payload.voting.status === 'revealed' &&
              event.payload.voting.winnerMovieId
            ) {
              triggerConfetti(false);
            }
            return {
              ...prev,
              version: Math.max(prev.version, event.payload.version),
              voting: event.payload.voting,
            };
          });
          return;
        }
        case 'voting:tiebreak_draw': {
          setRoom((prev) =>
            prev
              ? {
                  ...prev,
                  version: Math.max(prev.version, event.payload.version),
                  voting: event.payload.voting,
                }
              : prev
          );
          runTiebreakAnimation(event.payload.candidates, event.payload.winnerMovieId);
          return;
        }
        case 'watch_session:updated': {
          updateClockOffset(event.payload.serverTime - Date.now());
          if (!event.payload.watchSession) {
            setPauseRequestNotice(null);
          }
          setRoom((prev) =>
            prev
              ? {
                  ...prev,
                  version: Math.max(prev.version, event.payload.version),
                  watchSession: event.payload.watchSession,
                }
              : prev
          );
          return;
        }
        case 'watch_session:pause_requested': {
          setPauseRequestNotice({
            byName: event.payload.byName,
            reason: event.payload.reason,
            at: event.payload.at,
          });
          showToast(
            event.payload.reason
              ? `${event.payload.byName} pediu pausa: ${event.payload.reason}`
              : `${event.payload.byName} pediu uma pausa!`,
            'warning'
          );
          return;
        }
        case 'spotlight:updated': {
          setRoom((prev) => {
            if (!prev) return prev;
            if (event.payload.version < prev.version) return prev;
            return {
              ...prev,
              version: Math.max(prev.version, event.payload.version),
              spotlight: event.payload.spotlight,
            };
          });
          return;
        }
        case 'review:updated': {
          setRoom((prev) =>
            prev
              ? {
                  ...prev,
                  version: Math.max(prev.version, event.payload.version),
                  reviews: {
                    ...prev.reviews,
                    [event.payload.movieId]: event.payload.reviews,
                  },
                }
              : prev
          );
          return;
        }
        case 'review:prompt': {
          setActiveReviewMovieId(event.payload.movieId);
          showToast(`Hora de avaliar: ${event.payload.movieTitle}!`, 'info');
          return;
        }
        case 'reaction:burst': {
          const now = Date.now();
          pendingLocalReactionsRef.current = pendingLocalReactionsRef.current.filter(
            (r) => now - r.at < 4_000
          );
          if (event.payload.byParticipantId === participantIdRef.current) {
            const matchIdx = pendingLocalReactionsRef.current.findIndex(
              (r) => r.emoji === event.payload.emoji
            );
            if (matchIdx >= 0) {
              pendingLocalReactionsRef.current.splice(matchIdx, 1);
              return;
            }
          }
          spawnFloatingReaction(
            event.payload.emoji,
            event.payload.byName,
            event.payload.id
          );
          return;
        }
        case 'activity:appended': {
          setRoom((prev) =>
            prev
              ? {
                  ...prev,
                  activity: [event.payload.event, ...prev.activity].slice(0, 50),
                }
              : prev
          );
          return;
        }
        case 'stream:state': {
          const st = event.payload.stream;
          streamManagerRef.current?.setActiveStreamMeta(st.streamId, st.quality);
          setStreamState(st.active ? st : null);
          if (!st.active) {
            streamManagerRef.current?.stopViewing(false);
            setIsWatchingStream(false);
          }
          return;
        }
        case 'stream:viewer_joined': {
          void streamManagerRef.current?.handleViewerJoined(
            event.payload.streamId,
            event.payload.viewerId
          );
          return;
        }
        case 'stream:viewer_left': {
          streamManagerRef.current?.handleViewerLeft(event.payload.viewerId);
          return;
        }
        case 'stream:signal': {
          void streamManagerRef.current?.handleSignal(
            event.payload.fromParticipantId,
            event.payload.streamId,
            event.payload.signal
          );
          return;
        }
        case 'error': {
          showToast(event.payload.message, 'error');
          return;
        }
      }
    },
    [resyncRoom, runTiebreakAnimation, showToast, spawnFloatingReaction, token, updateClockOffset]
  );

  // Manage WebRTC P2P stream lifecycle per active online room
  useEffect(() => {
    if (isSoloMode || !room?.code) {
      streamManagerRef.current?.dispose();
      streamManagerRef.current = null;
      setStreamState(null);
      setStreamSetupOpen(false);
      setIsWatchingStream(false);
      setStreamViewerStatus('idle');
      setLocalMediaStream(null);
      setRemoteMediaStream(null);
      return;
    }

    const mgr = new WebRtcScreenStreamManager({
      sendWs: (evt) => wsRef.current?.send(evt),
      onLocalStreamChange: setLocalMediaStream,
      onRemoteStreamChange: setRemoteMediaStream,
      onViewerStateChange: setStreamViewerStatus,
      onHostStreamEndedUnexpectedly: () => {
        showToast('Compartilhamento de tela encerrado.', 'info');
      },
      onWarning: (msg) => showToast(msg, 'warning'),
      onError: (msg) => showToast(msg, 'error'),
    });
    streamManagerRef.current = mgr;

    return () => {
      mgr.dispose();
      if (streamManagerRef.current === mgr) {
        streamManagerRef.current = null;
      }
      setStreamState(null);
      setStreamSetupOpen(false);
      setIsWatchingStream(false);
      setStreamViewerStatus('idle');
      setLocalMediaStream(null);
      setRemoteMediaStream(null);
    };
  }, [isSoloMode, room?.code, showToast]);

  // Manage WebSocket lifecycle for active online room
  useEffect(() => {
    if (isSoloMode || !room?.code || !token || !endpointConfig.wsUrl) {
      wsRef.current?.disconnect();
      wsRef.current = null;
      return;
    }

    const client = new RoomWsClient(endpointConfig.wsUrl, room.code, token, {
      onStatusChange: setWsStatus,
      onEvent: handleWsEvent,
      onAuthRejected: () => {
        showToast('Sessão expirada ou inválida. Entre na sala novamente.', 'error');
        setLobbyPrefillCode(room.code);
        setLobbyInitialTab('join');
        setLobbyCancelable(false);
        setLobbyOpen(true);
      },
    });
    wsRef.current = client;
    client.connect();

    const handleFastReconnect = () => {
      if (document.visibilityState === 'visible') {
        client.reconnectNow();
      }
    };
    window.addEventListener('online', handleFastReconnect);
    document.addEventListener('visibilitychange', handleFastReconnect);

    return () => {
      window.removeEventListener('online', handleFastReconnect);
      document.removeEventListener('visibilitychange', handleFastReconnect);
      client.disconnect();
      if (wsRef.current === client) {
        wsRef.current = null;
      }
    };
  }, [endpointConfig.wsUrl, handleWsEvent, isSoloMode, room?.code, showToast, token]);

  // Initial bootstrap: probe health & restore saved room or Solo mode without flashing Lobby
  useEffect(() => {
    let cancelled = false;

    async function bootstrap(): Promise<void> {
      const urlCode = getRoomCodeFromUrl();
      const urlInvite = readInviteKeyFromUrl();
      let reachable = false;
      let probedHealth: HealthResponse | null = null;

      if (!endpointConfig.isStaticWithoutBackend) {
        setCheckingBackend(true);
        setWakingBackend(false);
        const startedAt = Date.now();
        try {
          probedHealth = await http.getHealth(20_000);
          reachable = probedHealth.status === 'ok';
        } catch (err) {
          const elapsed = Date.now() - startedAt;
          const status = err instanceof ApiClientError ? err.status : 0;
          const maybeColdStart =
            elapsed >= 4_000 &&
            (status === 0 || status === 408 || status === 502 || status === 503 || status === 504);
          if (maybeColdStart && !cancelled) {
            setWakingBackend(true);
            try {
              probedHealth = await http.getHealth(35_000);
              reachable = probedHealth.status === 'ok';
            } catch {
              reachable = false;
            }
          } else {
            reachable = false;
          }
        }
      }

      if (cancelled) return;
      stripInviteKeyFromUrl();
      setHealth(probedHealth);
      setBackendReachable(reachable);
      setWakingBackend(false);
      setCheckingBackend(false);

      if (reachable) {
        const candidateCode =
          urlCode ||
          (() => {
            try {
              return localStorage.getItem(LAST_ROOM_KEY) ?? '';
            } catch {
              return '';
            }
          })();

        if (candidateCode) {
          const saved = readStoredSession(candidateCode);
          if (saved) {
            try {
              const snap = await http.getRoom(candidateCode, saved.token);
              if (!cancelled) {
                const meNow = snap.room.participants.find((p) => p.id === saved.participantId);
                setIsSoloMode(false);
                setSoloModeSavedActive(false);
                setRoom(snap.room);
                setParticipantId(saved.participantId);
                setToken(saved.token);
                updateClockOffset(snap.serverTime - Date.now());
                setRecentRooms(
                  saveRecentRoomEntry({
                    code: snap.room.code,
                    nickname: meNow?.nickname ?? saved.nickname,
                    isHost: Boolean(meNow?.isHost),
                    lastVisitedAt: Date.now(),
                  })
                );
                setLobbyPrefillInviteKey('');
                syncRoomCodeToUrl(snap.room.code);
                setLobbyOpen(false);
                setBootstrapping(false);
                return;
              }
            } catch {
              setInviteKey(null);
              if (!urlCode) {
                clearLastRoom();
              }
            }
          }
        }

        if (!cancelled) {
          setInviteKey(null);
          setLobbyPrefillCode(urlCode);
          setLobbyPrefillInviteKey(urlInvite);
          setLobbyInitialTab(urlCode ? 'join' : 'create');
          setLobbyCancelable(false);
          setLobbyOpen(true);
          setBootstrapping(false);
        }
        return;
      }

      // Backend unreachable / static without backend
      if (isSoloModeSavedActive()) {
        const solo = loadSoloSnapshot();
        if (!cancelled) {
          setInviteKey(null);
          setIsSoloMode(true);
          setRoom(solo);
          setParticipantId(getSoloMe(solo).id);
          setToken(null);
          setLobbyOpen(false);
          setBootstrapping(false);
          return;
        }
      }

      if (!cancelled) {
        setInviteKey(null);
        setLobbyPrefillCode(urlCode);
        setLobbyPrefillInviteKey(urlInvite);
        setLobbyInitialTab(urlCode ? 'join' : 'create');
        setLobbyCancelable(false);
        setLobbyOpen(true);
        setBootstrapping(false);
      }
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [endpointConfig.isStaticWithoutBackend, http]);

  useEffect(() => {
    if (isSoloMode || !room?.code || !token || !me?.isHost) {
      setInviteKey(null);
      return;
    }
    let cancelled = false;
    void http
      .getInviteKey(room.code, token)
      .then((res) => {
        if (!cancelled) {
          setInviteKey(res.inviteKey ?? null);
        }
      })
      .catch(() => {
        // ignore transient invite fetch errors
      });
    return () => {
      cancelled = true;
    };
  }, [http, isSoloMode, me?.isHost, room?.code, token]);

  const removeRecentRoom = useCallback((code: string) => {
    setRecentRooms(removeRecentRoomEntry(code));
  }, []);

  const ensureInviteKey = useCallback(async (): Promise<string | null> => {
    if (isSoloMode || !room?.code || !token || !me?.isHost) return null;
    if (inviteKey) return inviteKey;
    const res = await http.getInviteKey(room.code, token);
    const nextKey = res.inviteKey ?? null;
    setInviteKey(nextKey);
    return nextKey;
  }, [http, inviteKey, isSoloMode, me?.isHost, room?.code, token]);

  const rotateInviteKey = useCallback(async (): Promise<string | null> => {
    if (isSoloMode || !room?.code || !token || !me?.isHost) return null;
    const res = await http.rotateInviteKey(room.code, token);
    const nextKey = res.inviteKey ?? null;
    setInviteKey(nextKey);
    showToast('Novo link de convite gerado! O link anterior foi revogado.', 'success');
    return nextKey;
  }, [http, isSoloMode, me?.isHost, room?.code, showToast, token]);

  const retryBackendCheck = useCallback(async (): Promise<boolean> => {
    if (endpointConfig.isStaticWithoutBackend) return false;
    setCheckingBackend(true);
    setWakingBackend(false);
    const startedAt = Date.now();
    try {
      const h = await http.getHealth(20_000);
      const reachable = h.status === 'ok';
      setHealth(h);
      setBackendReachable(reachable);
      return reachable;
    } catch (err) {
      const elapsed = Date.now() - startedAt;
      const status = err instanceof ApiClientError ? err.status : 0;
      const maybeColdStart =
        elapsed >= 4_000 &&
        (status === 0 || status === 408 || status === 502 || status === 503 || status === 504);
      if (maybeColdStart) {
        setWakingBackend(true);
        try {
          const h = await http.getHealth(35_000);
          const reachable = h.status === 'ok';
          setHealth(h);
          setBackendReachable(reachable);
          return reachable;
        } catch {
          // fall through to unreachable
        }
      }
      setHealth(null);
      setBackendReachable(false);
      return false;
    } finally {
      setWakingBackend(false);
      setCheckingBackend(false);
    }
  }, [endpointConfig.isStaticWithoutBackend, http]);

  const updateBackendApiUrl = useCallback(
    async (rawUrl: string): Promise<boolean> => {
      saveCustomApiUrl(rawUrl);
      const next = resolveBackendConfig();
      setEndpointConfig(next);
      if (!next.isStaticWithoutBackend) {
        setCheckingBackend(true);
        try {
          const probe = new HttpClient(next.apiBaseUrl);
          const h = await probe.getHealth(20_000);
          setHealth(h);
          setBackendReachable(true);
          showToast('Servidor conectado!', 'success');
          return true;
        } catch {
          setHealth(null);
          setBackendReachable(false);
          showToast('Não foi possível conectar nesse endereço.', 'error');
          return false;
        } finally {
          setCheckingBackend(false);
        }
      }
      return false;
    },
    [showToast]
  );

  const createRoom = useCallback(
    async (input: { code?: string; nickname: string; hostPin: string }) => {
      const res = await http.createRoom({
        ...(input.code ? { code: sanitizeRoomCode(input.code) } : {}),
        nickname: input.nickname.trim(),
        hostPin: input.hostPin.trim(),
        requireInviteKey: true,
      });
      setBackendReachable(true);
      setCheckingBackend(false);
      setIsSoloMode(false);
      setSoloModeSavedActive(false);
      saveStoredSession({
        roomCode: res.room.code,
        token: res.token,
        participantId: res.participant.id,
        nickname: res.participant.nickname,
      });
      setRecentRooms(
        saveRecentRoomEntry({
          code: res.room.code,
          nickname: res.participant.nickname,
          isHost: true,
          lastVisitedAt: Date.now(),
        })
      );
      setInviteKey(res.inviteKey ?? null);
      setLobbyPrefillInviteKey('');
      setRoom(res.room);
      setParticipantId(res.participant.id);
      setToken(res.token);
      syncRoomCodeToUrl(res.room.code);
      setLobbyOpen(false);
      showToast('Sala criada como Host!', 'success');
    },
    [http, showToast]
  );

  const joinRoom = useCallback(
    async (input: { code: string; nickname: string; hostPin?: string; inviteKey?: string }) => {
      const code = sanitizeRoomCode(input.code);
      if (!code) {
        throw new ApiClientError(400, 'VALIDATION_ERROR', 'Informe o código da sala.');
      }
      const existingSession = readStoredSession(code);
      const trimmedPin = input.hostPin?.trim();
      const trimmedInvite = input.inviteKey?.trim();
      const res = await http.joinRoom(code, {
        nickname: input.nickname.trim(),
        ...(existingSession?.token ? { resumeToken: existingSession.token } : {}),
        ...(trimmedInvite ? { inviteKey: trimmedInvite } : {}),
        ...(trimmedPin ? { hostPin: trimmedPin } : {}),
      });
      saveStoredSession({
        roomCode: res.room.code,
        token: res.token,
        participantId: res.participant.id,
        nickname: res.participant.nickname,
      });

      const enteredAsHost = res.participant.isHost;
      setRecentRooms(
        saveRecentRoomEntry({
          code: res.room.code,
          nickname: res.participant.nickname,
          isHost: enteredAsHost,
          lastVisitedAt: Date.now(),
        })
      );
      setInviteKey(null);
      setLobbyPrefillInviteKey('');
      setBackendReachable(true);
      setCheckingBackend(false);
      setIsSoloMode(false);
      setSoloModeSavedActive(false);
      setRoom(res.room);
      setParticipantId(res.participant.id);
      setToken(res.token);
      syncRoomCodeToUrl(res.room.code);
      setLobbyOpen(false);
      showToast(enteredAsHost ? 'Conectado à sala como Host!' : 'Conectado à sala!', 'success');
    },
    [http, showToast]
  );

  const hasSavedRoomSession = useCallback((code: string): boolean => {
    const sanitized = sanitizeRoomCode(code);
    return Boolean(sanitized && readStoredSession(sanitized));
  }, []);

  const reenterSavedRoom = useCallback(
    async (code: string): Promise<boolean> => {
      const sanitized = sanitizeRoomCode(code);
      if (!sanitized) return false;
      const saved = readStoredSession(sanitized);
      if (!saved) return false;
      try {
        const snap = await http.getRoom(saved.roomCode, saved.token);
        const meNow = snap.room.participants.find((p) => p.id === saved.participantId);
        setBackendReachable(true);
        setCheckingBackend(false);
        setIsSoloMode(false);
        setSoloModeSavedActive(false);
        saveStoredSession(saved);
        setRecentRooms(
          saveRecentRoomEntry({
            code: snap.room.code,
            nickname: meNow?.nickname ?? saved.nickname,
            isHost: Boolean(meNow?.isHost),
            lastVisitedAt: Date.now(),
          })
        );
        setInviteKey(null);
        setLobbyPrefillInviteKey('');
        setRoom(snap.room);
        setParticipantId(saved.participantId);
        setToken(saved.token);
        updateClockOffset(snap.serverTime - Date.now());
        syncRoomCodeToUrl(snap.room.code);
        setLobbyOpen(false);
        showToast(meNow?.isHost ? 'Reconectado como Host!' : 'Reconectado à sala!', 'success');
        return true;
      } catch {
        return false;
      }
    },
    [http, showToast]
  );

  const enterSoloMode = useCallback(
    (nickname?: string) => {
      const existing = loadSoloSnapshot();
      const chosen =
        nickname && nickname.trim().length > 0
          ? {
              ...existing,
              participants: existing.participants.map((p, idx) =>
                idx === 0 ? { ...p, nickname: nickname.trim() } : p
              ),
            }
          : existing;
      saveSoloSnapshot(chosen);
      setInviteKey(null);
      setSoloModeSavedActive(true);
      setIsSoloMode(true);
      setRoom(chosen);
      setParticipantId(getSoloMe(chosen).id);
      setToken(null);
      setLobbyOpen(false);
      showToast('Modo Solo local ativado (salvo neste navegador).', 'info');
    },
    [showToast]
  );

  const openSwitchRoomModal = useCallback(() => {
    setLobbyCancelable(Boolean(room));
    setLobbyInitialTab('join');
    setLobbyPrefillCode('');
    setLobbyPrefillInviteKey('');
    setLobbyOpen(true);
  }, [room]);

  const closeLobbyModal = useCallback(() => {
    if (room) {
      setLobbyOpen(false);
    }
  }, [room]);

  const updateSoloRoom = useCallback(
    (updater: (prev: RoomSnapshot) => RoomSnapshot) => {
      setRoom((prev) => {
        const base = prev ?? createInitialSoloSnapshot();
        const next = updater(base);
        saveSoloSnapshot(next);
        return next;
      });
    },
    []
  );

  const requireOnlineAuth = useCallback((): { code: string; token: string } => {
    const code = roomRef.current?.code;
    const tok = tokenRef.current;
    if (!code || !tok) {
      throw new Error('Sem sessão ativa');
    }
    return { code, token: tok };
  }, []);

  const hostAuth = useCallback(
    async (pin: string) => {
      if (isSoloMode) return;
      const { code, token: authToken } = requireOnlineAuth();
      await http.hostAuth(code, authToken, pin);
      const snap = await http.getRoom(code, authToken);
      setRoom(snap.room);
      const meNow = snap.room.participants.find((p) => p.id === participantIdRef.current);
      if (meNow) {
        setRecentRooms(
          saveRecentRoomEntry({
            code: snap.room.code,
            nickname: meNow.nickname,
            isHost: true,
            lastVisitedAt: Date.now(),
          })
        );
      }
      showToast('Modo Host ativado!', 'success');
    },
    [http, isSoloMode, requireOnlineAuth, showToast]
  );

  const hostLeave = useCallback(async () => {
    if (isSoloMode) return;
    const { code, token: authToken } = requireOnlineAuth();
    streamManagerRef.current?.stopHosting(true);
    setStreamSetupOpen(false);
    await http.hostLeave(code, authToken);
    const snap = await http.getRoom(code, authToken);
    setRoom(snap.room);
    setInviteKey(null);
    const meNow = snap.room.participants.find((p) => p.id === participantIdRef.current);
    if (meNow) {
      setRecentRooms(
        saveRecentRoomEntry({
          code: snap.room.code,
          nickname: meNow.nickname,
          isHost: false,
          lastVisitedAt: Date.now(),
        })
      );
    }
    showToast('Você saiu do Modo Host.', 'info');
  }, [http, isSoloMode, requireOnlineAuth, showToast]);

  const updateSettings = useCallback(
    async (patch: UpdateSettingsRequest) => {
      if (isSoloMode) {
        updateSoloRoom((prev) => ({
          ...prev,
          version: prev.version + 1,
          settings: { ...prev.settings, ...patch },
        }));
        showToast('Configurações salvas!', 'success');
        return;
      }
      const { code, token: authToken } = requireOnlineAuth();
      const res = await http.updateSettings(code, authToken, patch);
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              version: Math.max(prev.version, res.version),
              settings: res.settings,
            }
          : prev
      );
      showToast('Configurações da sala atualizadas!', 'success');
    },
    [http, isSoloMode, requireOnlineAuth, showToast, updateSoloRoom]
  );

  const toggleWatched = useCallback(
    async (movieId: string, watched: boolean) => {
      if (isSoloMode) {
        updateSoloRoom((prev) => {
          const nextWatched = { ...prev.watched };
          const nextSeenBefore = { ...prev.seenBefore };
          const currentMe = getSoloMe(prev);
          if (watched) {
            nextWatched[movieId] = {
              byParticipantId: currentMe.id,
              byName: currentMe.nickname,
              at: Date.now(),
            };
            const currentSet = new Set(nextSeenBefore[movieId] ?? []);
            currentSet.add(currentMe.id);
            nextSeenBefore[movieId] = Array.from(currentSet);
          } else {
            delete nextWatched[movieId];
          }
          return recomputeSoloVoting(
            {
              ...prev,
              version: prev.version + 1,
              watched: nextWatched,
              seenBefore: nextSeenBefore,
            },
            prev.voting.myVotedMovieId
          );
        });
        showToast(watched ? 'Marcado como assistido!' : 'Desmarcado.', 'success');
        return;
      }
      const { code, token: authToken } = requireOnlineAuth();
      const myId = participantIdRef.current;
      setRoom((prev) => {
        if (!prev) return prev;
        const nextWatched = { ...prev.watched };
        const nextSeenBefore = watched && myId ? { ...prev.seenBefore } : prev.seenBefore;
        const currentMe = myId ? prev.participants.find((p) => p.id === myId) : undefined;
        if (watched) {
          nextWatched[movieId] = {
            byParticipantId: myId ?? '',
            byName: currentMe?.nickname ?? 'Você',
            at: Date.now(),
          };
          if (myId) {
            const currentSet = new Set(nextSeenBefore[movieId] ?? []);
            currentSet.add(myId);
            nextSeenBefore[movieId] = Array.from(currentSet);
          }
        } else {
          delete nextWatched[movieId];
        }
        return { ...prev, watched: nextWatched, seenBefore: nextSeenBefore };
      });
      try {
        const res = await http.setWatched(code, authToken, movieId, watched);
        setRoom((prev) =>
          prev
            ? {
                ...prev,
                version: Math.max(prev.version, res.version),
                watched: res.watched,
              }
            : prev
        );
        showToast(watched ? 'Marcado como assistido!' : 'Marcado como pendente.', 'success');
      } catch (err) {
        void resyncRoom(code, authToken);
        showToast(
          err instanceof Error ? err.message : 'Erro ao atualizar status.',
          'error'
        );
      }
    },
    [http, isSoloMode, requireOnlineAuth, resyncRoom, showToast, updateSoloRoom]
  );

  const toggleSeenBefore = useCallback(
    async (movieId: string, seen: boolean) => {
      if (isSoloMode) {
        updateSoloRoom((prev) => {
          const meId = getSoloMe(prev).id;
          const current = new Set(prev.seenBefore[movieId] ?? []);
          if (seen) current.add(meId);
          else current.delete(meId);
          return {
            ...prev,
            version: prev.version + 1,
            seenBefore: { ...prev.seenBefore, [movieId]: Array.from(current) },
          };
        });
        return;
      }
      const { code, token: authToken } = requireOnlineAuth();
      const myId = participantIdRef.current;
      if (myId) {
        setRoom((prev) => {
          if (!prev) return prev;
          const current = new Set(prev.seenBefore[movieId] ?? []);
          if (seen) current.add(myId);
          else current.delete(myId);
          return {
            ...prev,
            seenBefore: { ...prev.seenBefore, [movieId]: Array.from(current) },
          };
        });
      }
      try {
        const res = await http.setSeenBefore(code, authToken, movieId, seen);
        setRoom((prev) =>
          prev
            ? {
                ...prev,
                version: Math.max(prev.version, res.version),
                seenBefore: res.seenBefore,
              }
            : prev
        );
      } catch (err) {
        void resyncRoom(code, authToken);
        showToast(err instanceof Error ? err.message : 'Erro ao atualizar.', 'error');
      }
    },
    [http, isSoloMode, requireOnlineAuth, resyncRoom, showToast, updateSoloRoom]
  );

  const updateLoki = useCallback(
    async (patch: { mode?: LokiMode; episodeToggle?: { id: string; watched: boolean } }) => {
      if (isSoloMode) {
        updateSoloRoom((prev) => setSoloLoki(prev, patch));
        return;
      }
      const { code, token: authToken } = requireOnlineAuth();
      setRoom((prev) => {
        if (!prev) return prev;
        const nextEpisodes = { ...prev.lokiEpisodes };
        if (patch.episodeToggle) {
          nextEpisodes[patch.episodeToggle.id] = patch.episodeToggle.watched;
        }
        return {
          ...prev,
          lokiMode: patch.mode ?? prev.lokiMode,
          lokiEpisodes: nextEpisodes,
        };
      });
      try {
        const res = await http.patchLoki(code, authToken, patch);
        setRoom((prev) =>
          prev
            ? {
                ...prev,
                version: Math.max(prev.version, res.version),
                lokiMode: res.lokiMode,
                lokiEpisodes: res.lokiEpisodes,
              }
            : prev
        );
      } catch (err) {
        void resyncRoom(code, authToken);
        showToast(
          err instanceof Error ? err.message : 'Erro ao atualizar Loki.',
          'error'
        );
      }
    },
    [http, isSoloMode, requireOnlineAuth, resyncRoom, showToast, updateSoloRoom]
  );

  const addCustomMovie = useCallback(
    async (input: CustomMovieInput) => {
      if (isSoloMode) {
        updateSoloRoom((prev) => addSoloCustomMovie(prev, input));
        showToast(`"${input.title}" adicionado!`, 'success');
        return;
      }
      const { code, token: authToken } = requireOnlineAuth();
      const res = await http.addMovie(code, authToken, input);
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              version: Math.max(prev.version, res.version),
              movies: prev.movies.some((m) => m.id === res.movie.id)
                ? prev.movies
                : [...prev.movies, res.movie],
            }
          : prev
      );
      showToast(`"${res.movie.title}" adicionado à maratona!`, 'success');
    },
    [http, isSoloMode, requireOnlineAuth, showToast, updateSoloRoom]
  );

  const deleteMovie = useCallback(
    async (movieId: string) => {
      if (isSoloMode) {
        updateSoloRoom((prev) => ({
          ...prev,
          version: prev.version + 1,
          movies: prev.movies.filter((m) => m.id !== movieId),
        }));
        showToast('Título removido.', 'info');
        return;
      }
      const { code, token: authToken } = requireOnlineAuth();
      const res = await http.deleteMovie(code, authToken, movieId);
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              version: Math.max(prev.version, res.version),
              movies: prev.movies.filter((m) => m.id !== res.removedMovieId),
            }
          : prev
      );
      showToast('Título removido.', 'info');
    },
    [http, isSoloMode, requireOnlineAuth, showToast, updateSoloRoom]
  );

  const searchTmdb = useCallback(
    async (query: string): Promise<TmdbSearchResult[]> => {
      if (isSoloMode) return [];
      const { token: authToken } = requireOnlineAuth();
      const res = await http.searchTmdb(authToken, query);
      return res.results;
    },
    [http, isSoloMode, requireOnlineAuth]
  );

  const searchCatalog = useCallback(
    async (query: string): Promise<CatalogSearchResult[]> => {
      const trimmed = query.trim();
      if (!trimmed) return [];
      if (isSoloMode) {
        const { filterQuickSuggestions } = await import('../features/host/quickSuggestions');
        return filterQuickSuggestions(trimmed);
      }
      const { token: authToken } = requireOnlineAuth();
      const res = await http.searchCatalog(authToken, trimmed);
      return res.results;
    },
    [http, isSoloMode, requireOnlineAuth]
  );

  const openVoting = useCallback(
    async (opts: { blind?: boolean; resetExistingVotes?: boolean }) => {
      if (isSoloMode) {
        updateSoloRoom((prev) => ({
          ...prev,
          version: prev.version + 1,
          voting: {
            ...prev.voting,
            status: 'open',
            blind: Boolean(opts.blind),
            winnerMovieId: null,
            tiedMovieIds: [],
          },
        }));
        return;
      }
      const { code, token: authToken } = requireOnlineAuth();
      const res = await http.openVoting(code, authToken, opts);
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              version: Math.max(prev.version, res.version),
              voting: res.voting,
            }
          : prev
      );
      showToast(
        opts.blind ? 'Votação secreta aberta!' : 'Votação ao vivo aberta!',
        'success'
      );
    },
    [http, isSoloMode, requireOnlineAuth, showToast, updateSoloRoom]
  );

  const revealVoting = useCallback(async () => {
    if (isSoloMode) {
      updateSoloRoom((prev) => {
        const winner = prev.voting.myVotedMovieId;
        return {
          ...prev,
          version: prev.version + 1,
          voting: {
            ...prev.voting,
            status: 'revealed',
            winnerMovieId: winner,
            tiedMovieIds: [],
          },
        };
      });
      triggerConfetti(false);
      return;
    }
    const { code, token: authToken } = requireOnlineAuth();
    const res = await http.revealVoting(code, authToken);
    setRoom((prev) =>
      prev
        ? {
            ...prev,
            version: Math.max(prev.version, res.version),
            voting: res.voting,
          }
        : prev
    );
    if (res.voting.winnerMovieId) {
      triggerConfetti(false);
    }
  }, [http, isSoloMode, requireOnlineAuth, updateSoloRoom]);

  const tiebreakVoting = useCallback(
    async (input: { mode: 'random' } | { mode: 'manual'; movieId: string }) => {
      if (isSoloMode) return;
      const { code, token: authToken } = requireOnlineAuth();
      const res = await http.tiebreakVoting(code, authToken, input);
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              version: Math.max(prev.version, res.version),
              voting: res.voting,
            }
          : prev
      );
      runTiebreakAnimation(res.candidates, res.winnerMovieId);
    },
    [http, isSoloMode, requireOnlineAuth, runTiebreakAnimation]
  );

  const resetVoting = useCallback(async () => {
    if (isSoloMode) {
      updateSoloRoom((prev) => ({
        ...prev,
        version: prev.version + 1,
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
      }));
      showToast('Votação zerada.', 'info');
      return;
    }
    const { code, token: authToken } = requireOnlineAuth();
    const res = await http.resetVoting(code, authToken);
    setRoom((prev) =>
      prev
        ? {
            ...prev,
            version: Math.max(prev.version, res.version),
            voting: res.voting,
          }
        : prev
    );
    showToast('Votação zerada.', 'info');
  }, [http, isSoloMode, requireOnlineAuth, showToast, updateSoloRoom]);

  const castVote = useCallback(
    async (movieId: string) => {
      if (isSoloMode) {
        updateSoloRoom((prev) => recomputeSoloVoting(prev, movieId));
        return;
      }
      const { code, token: authToken } = requireOnlineAuth();
      const myId = participantIdRef.current;
      if (myId) {
        setRoom((prev) => {
          if (!prev || prev.voting.status !== 'open' || prev.watched[movieId]) {
            return prev;
          }
          const myName = prev.participants.find((p) => p.id === myId)?.nickname ?? 'Você';
          const alreadyIn = prev.voting.votedParticipantIds.includes(myId);
          const nextIds = alreadyIn
            ? prev.voting.votedParticipantIds
            : [...prev.voting.votedParticipantIds, myId];
          const nextNames = alreadyIn
            ? prev.voting.votedParticipantNames
            : [...prev.voting.votedParticipantNames, myName];

          let nextTallies = prev.voting.tallies;
          if (!prev.voting.blind) {
            const stripped = (prev.voting.tallies ?? [])
              .map((t) => {
                const idx = t.voterIds.indexOf(myId);
                if (idx === -1) return t;
                const voterIds = t.voterIds.filter((_, i) => i !== idx);
                const voterNames = t.voterNames.filter((_, i) => i !== idx);
                return { ...t, count: voterIds.length, voterIds, voterNames };
              })
              .filter((t) => t.count > 0);
            const targetIdx = stripped.findIndex((t) => t.movieId === movieId);
            if (targetIdx >= 0) {
              const target = stripped[targetIdx]!;
              stripped[targetIdx] = {
                ...target,
                count: target.count + 1,
                voterIds: [...target.voterIds, myId],
                voterNames: [...target.voterNames, myName],
              };
            } else {
              stripped.push({
                movieId,
                count: 1,
                voterIds: [myId],
                voterNames: [myName],
              });
            }
            stripped.sort((a, b) => b.count - a.count);
            nextTallies = stripped;
          }

          return {
            ...prev,
            voting: {
              ...prev.voting,
              totalVotes: nextIds.length,
              votedParticipantIds: nextIds,
              votedParticipantNames: nextNames,
              myVotedMovieId: movieId,
              ...(prev.voting.blind ? {} : { tallies: nextTallies }),
            },
          };
        });
      }
      try {
        const res = await http.castVote(code, authToken, movieId);
        setRoom((prev) =>
          prev
            ? {
                ...prev,
                version: Math.max(prev.version, res.version),
                voting: res.voting,
              }
            : prev
        );
      } catch (err) {
        void resyncRoom(code, authToken);
        showToast(err instanceof Error ? err.message : 'Erro ao registrar voto.', 'error');
      }
    },
    [http, isSoloMode, requireOnlineAuth, resyncRoom, showToast, updateSoloRoom]
  );

  const removeVote = useCallback(async () => {
    if (isSoloMode) {
      updateSoloRoom((prev) => recomputeSoloVoting(prev, null));
      return;
    }
    const { code, token: authToken } = requireOnlineAuth();
    const myId = participantIdRef.current;
    if (myId) {
      setRoom((prev) => {
        if (!prev || prev.voting.status !== 'open') return prev;
        const removeIdx = prev.voting.votedParticipantIds.indexOf(myId);
        const nextIds =
          removeIdx >= 0
            ? prev.voting.votedParticipantIds.filter((_, i) => i !== removeIdx)
            : prev.voting.votedParticipantIds;
        const nextNames =
          removeIdx >= 0
            ? prev.voting.votedParticipantNames.filter((_, i) => i !== removeIdx)
            : prev.voting.votedParticipantNames;

        const nextTallies = prev.voting.blind
          ? undefined
          : (prev.voting.tallies ?? [])
              .map((t) => {
                const idx = t.voterIds.indexOf(myId);
                if (idx === -1) return t;
                const voterIds = t.voterIds.filter((_, i) => i !== idx);
                const voterNames = t.voterNames.filter((_, i) => i !== idx);
                return { ...t, count: voterIds.length, voterIds, voterNames };
              })
              .filter((t) => t.count > 0);

        return {
          ...prev,
          voting: {
            ...prev.voting,
            totalVotes: nextIds.length,
            votedParticipantIds: nextIds,
            votedParticipantNames: nextNames,
            myVotedMovieId: null,
            ...(prev.voting.blind ? {} : { tallies: nextTallies }),
          },
        };
      });
    }
    try {
      const res = await http.removeVote(code, authToken);
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              version: Math.max(prev.version, res.version),
              voting: res.voting,
            }
          : prev
      );
    } catch (err) {
      void resyncRoom(code, authToken);
      showToast(err instanceof Error ? err.message : 'Erro ao remover voto.', 'error');
    }
  }, [http, isSoloMode, requireOnlineAuth, resyncRoom, showToast, updateSoloRoom]);

  const startWatchSession = useCallback(
    async (movieId: string) => {
      if (isSoloMode) {
        const now = Date.now();
        updateSoloRoom((prev) => ({
          ...prev,
          version: prev.version + 1,
          watchSession: {
            movieId,
            status: 'lobby',
            startedByParticipantId: getSoloMe(prev).id,
            startedAt: now,
            readyParticipantIds: [],
            countdownSeconds: null,
            countdownTargetMs: null,
            anchorPositionSec: 0,
            anchorServerMs: now,
            pausedByName: null,
            pauseReason: null,
            updatedAt: now,
          },
        }));
        return;
      }
      const { code, token: authToken } = requireOnlineAuth();
      const res = await http.startWatchSession(code, authToken, movieId);
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              version: Math.max(prev.version, res.version),
              watchSession: res.watchSession,
            }
          : prev
      );
    },
    [http, isSoloMode, requireOnlineAuth, updateSoloRoom]
  );

  const setWatchReady = useCallback(
    async (ready: boolean) => {
      if (isSoloMode) {
        updateSoloRoom((prev) => {
          if (!prev.watchSession) return prev;
          const meId = getSoloMe(prev).id;
          const set = new Set(prev.watchSession.readyParticipantIds);
          if (ready) set.add(meId);
          else set.delete(meId);
          return {
            ...prev,
            watchSession: {
              ...prev.watchSession,
              readyParticipantIds: Array.from(set),
            },
          };
        });
        return;
      }
      const { code, token: authToken } = requireOnlineAuth();
      const myId = participantIdRef.current;
      if (myId) {
        setRoom((prev) => {
          if (!prev?.watchSession) return prev;
          const set = new Set(prev.watchSession.readyParticipantIds);
          if (ready) set.add(myId);
          else set.delete(myId);
          return {
            ...prev,
            watchSession: {
              ...prev.watchSession,
              readyParticipantIds: Array.from(set),
            },
          };
        });
      }
      try {
        const res = await http.setWatchReady(code, authToken, ready);
        setRoom((prev) =>
          prev
            ? {
                ...prev,
                version: Math.max(prev.version, res.version),
                watchSession: res.watchSession,
              }
            : prev
        );
      } catch (err) {
        void resyncRoom(code, authToken);
        showToast(err instanceof Error ? err.message : 'Erro ao atualizar prontidão.', 'error');
      }
    },
    [http, isSoloMode, requireOnlineAuth, resyncRoom, showToast, updateSoloRoom]
  );

  const startWatchCountdown = useCallback(
    async (seconds: 3 | 5 = 3) => {
      if (isSoloMode) {
        const now = Date.now();
        const target = now + seconds * 1000;
        updateSoloRoom((prev) =>
          prev.watchSession
            ? {
                ...prev,
                watchSession: {
                  ...prev.watchSession,
                  status: 'counting_down',
                  countdownSeconds: seconds,
                  countdownTargetMs: target,
                  anchorPositionSec: 0,
                  anchorServerMs: target,
                  updatedAt: now,
                },
              }
            : prev
        );
        return;
      }
      const { code, token: authToken } = requireOnlineAuth();
      const res = await http.startWatchCountdown(code, authToken, seconds);
      updateClockOffset(res.serverTime - Date.now());
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              version: Math.max(prev.version, res.version),
              watchSession: res.watchSession,
            }
          : prev
      );
    },
    [http, isSoloMode, requireOnlineAuth, updateSoloRoom]
  );

  const controlWatchPlayback = useCallback(
    async (input: {
      action: 'play' | 'pause' | 'seek';
      positionSec?: number;
      reason?: string;
    }) => {
      if (isSoloMode) {
        const now = Date.now();
        updateSoloRoom((prev) => {
          if (!prev.watchSession) return prev;
          const ws = prev.watchSession;
          const currentPos =
            ws.status === 'playing'
              ? ws.anchorPositionSec + Math.max(0, (now - ws.anchorServerMs) / 1000)
              : ws.anchorPositionSec;
          return {
            ...prev,
            watchSession: {
              ...ws,
              status:
                input.action === 'pause'
                  ? 'paused'
                  : 'playing',
              anchorPositionSec: input.positionSec ?? currentPos,
              anchorServerMs: now,
              pausedByName: input.action === 'pause' ? 'Você' : null,
              pauseReason: input.action === 'pause' ? input.reason ?? null : null,
              updatedAt: now,
            },
          };
        });
        return;
      }
      const { code, token: authToken } = requireOnlineAuth();
      const res = await http.controlWatchPlayback(code, authToken, input);
      updateClockOffset(res.serverTime - Date.now());
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              version: Math.max(prev.version, res.version),
              watchSession: res.watchSession,
            }
          : prev
      );
    },
    [http, isSoloMode, requireOnlineAuth, updateSoloRoom]
  );

  const finishWatchSession = useCallback(
    async (opts: { markWatched?: boolean; promptReviews?: boolean }) => {
      if (isSoloMode) {
        const movieId = roomRef.current?.watchSession?.movieId;
        if (movieId && opts.markWatched) {
          await toggleWatched(movieId, true);
        }
        updateSoloRoom((prev) => ({ ...prev, watchSession: null }));
        if (movieId && opts.promptReviews) {
          setActiveReviewMovieId(movieId);
        }
        return;
      }
      const movieId = roomRef.current?.watchSession?.movieId;
      const { code, token: authToken } = requireOnlineAuth();
      const res = await http.finishWatchSession(code, authToken, opts);
      setPauseRequestNotice(null);
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              version: Math.max(prev.version, res.version),
              watchSession: null,
            }
          : prev
      );
      if (opts.markWatched) {
        await resyncRoom(code, authToken);
      }
      if (opts.promptReviews && movieId) {
        setActiveReviewMovieId(movieId);
      }
    },
    [http, isSoloMode, requireOnlineAuth, resyncRoom, toggleWatched, updateSoloRoom]
  );

  const sendPauseRequest = useCallback(
    (reason?: string) => {
      if (isSoloMode) {
        setPauseRequestNotice({ byName: 'Você', reason, at: Date.now() });
        return;
      }
      wsRef.current?.send({
        type: 'watch:pause_request',
        payload: { ...(reason?.trim() ? { reason: reason.trim() } : {}) },
      });
    },
    [isSoloMode]
  );

  const sendReaction = useCallback(
    (emoji: ReactionEmoji) => {
      if (reactionsMutedRef.current) {
        reactionsMutedRef.current = false;
        setReactionsMuted(false);
      }
      const myName =
        (participantIdRef.current
          ? roomRef.current?.participants.find((p) => p.id === participantIdRef.current)?.nickname
          : undefined) ?? 'Você';
      const localId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      spawnFloatingReaction(emoji, myName, localId);
      if (isSoloMode) {
        return;
      }
      pendingLocalReactionsRef.current.push({ emoji, at: Date.now() });
      wsRef.current?.reconnectNow();
      wsRef.current?.send({
        type: 'reaction:send',
        payload: { emoji },
      });
    },
    [isSoloMode, spawnFloatingReaction]
  );

  const updateSpotlight = useCallback(
    async (active: boolean, movieId?: string) => {
      if (isSoloMode) {
        updateSoloRoom((prev) => ({
          ...prev,
          spotlight: {
            active,
            movieId: movieId ?? prev.spotlight.movieId ?? prev.movies[0]?.id ?? null,
            hostParticipantId: active ? getSoloMe(prev).id : null,
            updatedAt: Date.now(),
          },
        }));
        return;
      }
      const { code, token: authToken } = requireOnlineAuth();
      const seq = ++spotlightSeqRef.current;
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              spotlight: {
                active,
                movieId: movieId ?? prev.spotlight.movieId ?? prev.movies[0]?.id ?? null,
                hostParticipantId: active ? participantId : null,
                updatedAt: Date.now(),
              },
            }
          : prev
      );
      const run = spotlightQueueRef.current
        .catch(() => {})
        .then(async () => {
          const res = await http.updateSpotlight(code, authToken, {
            active,
            ...(movieId ? { movieId } : {}),
          });
          setRoom((prev) => {
            if (!prev) return prev;
            const nextVersion = Math.max(prev.version, res.version);
            if (seq !== spotlightSeqRef.current) {
              return { ...prev, version: nextVersion };
            }
            return {
              ...prev,
              version: nextVersion,
              spotlight: res.spotlight,
            };
          });
        });
      spotlightQueueRef.current = run;
      return run;
    },
    [http, isSoloMode, participantId, requireOnlineAuth, updateSoloRoom]
  );

  const upsertReview = useCallback(
    async (
      movieId: string,
      input: { stars: number; comment?: string; hasSpoilers?: boolean }
    ) => {
      if (isSoloMode) {
        updateSoloRoom((prev) => {
          const currentMe = getSoloMe(prev);
          const list = [...(prev.reviews[movieId] ?? [])].filter(
            (r) => r.participantId !== currentMe.id
          );
          const nextReview: Review = {
            movieId,
            participantId: currentMe.id,
            participantName: currentMe.nickname,
            stars: input.stars,
            comment: (input.comment ?? '').trim().slice(0, 200),
            hasSpoilers: Boolean(input.hasSpoilers),
            updatedAt: Date.now(),
          };
          list.unshift(nextReview);
          return {
            ...prev,
            version: prev.version + 1,
            reviews: { ...prev.reviews, [movieId]: list },
          };
        });
        showToast('Avaliação salva!', 'success');
        return;
      }
      const { code, token: authToken } = requireOnlineAuth();
      const res = await http.upsertReview(code, authToken, movieId, input);
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              version: Math.max(prev.version, res.version),
              reviews: {
                ...prev.reviews,
                [movieId]: res.reviews,
              },
            }
          : prev
      );
      showToast('Avaliação publicada!', 'success');
    },
    [http, isSoloMode, requireOnlineAuth, showToast, updateSoloRoom]
  );

  const deleteReview = useCallback(
    async (movieId: string) => {
      if (isSoloMode) {
        updateSoloRoom((prev) => {
          const meId = getSoloMe(prev).id;
          return {
            ...prev,
            version: prev.version + 1,
            reviews: {
              ...prev.reviews,
              [movieId]: (prev.reviews[movieId] ?? []).filter(
                (r) => r.participantId !== meId
              ),
            },
          };
        });
        showToast('Avaliação removida.', 'info');
        return;
      }
      const { code, token: authToken } = requireOnlineAuth();
      const res = await http.deleteReview(code, authToken, movieId);
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              version: Math.max(prev.version, res.version),
              reviews: {
                ...prev.reviews,
                [movieId]: res.reviews,
              },
            }
          : prev
      );
      showToast('Avaliação removida.', 'info');
    },
    [http, isSoloMode, requireOnlineAuth, showToast, updateSoloRoom]
  );

  const fetchPodium = useCallback(async (): Promise<PodiumResponse> => {
    if (isSoloMode) {
      return computeSoloPodium(room ?? createInitialSoloSnapshot());
    }
    const { code, token: authToken } = requireOnlineAuth();
    return http.getPodium(code, authToken);
  }, [http, isSoloMode, requireOnlineAuth]);

  const exportBackup = useCallback(async (): Promise<RoomBackupPayload> => {
    if (isSoloMode) {
      return exportSoloBackup(room ?? createInitialSoloSnapshot());
    }
    const { code, token: authToken } = requireOnlineAuth();
    return http.exportRoom(code, authToken);
  }, [http, isSoloMode, requireOnlineAuth]);

  const importBackup = useCallback(
    async (backup: unknown) => {
      if (isSoloMode) {
        const payload = backup as RoomBackupPayload;
        if (!payload || payload.schemaVersion !== 1 || !Array.isArray(payload.movies)) {
          throw new Error('Arquivo de backup inválido.');
        }
        updateSoloRoom((prev) => ({
          ...prev,
          version: prev.version + 1,
          settings: payload.settings,
          lokiMode: payload.lokiMode,
          lokiEpisodes: payload.lokiEpisodes,
          movies: payload.movies,
          watched: payload.watched,
          reviews: Object.fromEntries(
            Object.entries(payload.reviews).map(([mId, list]) => [
              mId,
              list.map((r, i) => ({
                movieId: mId,
                participantId: r.participantId ?? `imp-${i}`,
                participantName: r.participantName,
                stars: r.stars,
                comment: r.comment,
                hasSpoilers: r.hasSpoilers,
                updatedAt: r.updatedAt,
              })),
            ])
          ),
        }));
        showToast('Backup importado!', 'success');
        return;
      }
      const { code, token: authToken } = requireOnlineAuth();
      const res = await http.importRoom(code, authToken, backup);
      setRoom(res.room);
      showToast('Backup da sala restaurado com sucesso!', 'success');
    },
    [http, isSoloMode, requireOnlineAuth, showToast, updateSoloRoom]
  );

  const startScreenShare = useCallback(
    async (quality: StreamQuality, captureAudio = true) => {
      if (isSoloMode || !roomRef.current) return;
      const mgr = streamManagerRef.current;
      if (!mgr) {
        throw new Error('Transmissão indisponível no momento.');
      }
      await mgr.startHosting(quality, captureAudio);
      setStreamSetupOpen(false);
    },
    [isSoloMode]
  );

  const switchScreenShare = useCallback(
    async (quality: StreamQuality, captureAudio = true) => {
      if (isSoloMode || !roomRef.current) return;
      const mgr = streamManagerRef.current;
      if (!mgr) return;
      await mgr.switchScreen(quality, captureAudio);
    },
    [isSoloMode]
  );

  const updateScreenShareQuality = useCallback(
    async (quality: StreamQuality) => {
      if (isSoloMode || !roomRef.current) return;
      const mgr = streamManagerRef.current;
      if (!mgr) return;
      await mgr.updateQuality(quality);
      setStreamState((prev) => (prev ? { ...prev, quality } : prev));
      const label =
        quality === '1080p60'
          ? '1080p 60fps'
          : quality === '1080p30'
            ? '1080p 30fps'
            : '720p 30fps';
      showToast(`Qualidade ajustada para ${label}.`, 'success');
    },
    [isSoloMode, showToast]
  );

  const getStreamLiveStats = useCallback(async (): Promise<StreamLiveStats | null> => {
    const mgr = streamManagerRef.current;
    if (!mgr) return null;
    return mgr.getLiveStats();
  }, []);

  const stopScreenShare = useCallback(() => {
    streamManagerRef.current?.stopHosting(true);
    setStreamSetupOpen(false);
    setStreamState(null);
  }, []);

  const joinScreenShare = useCallback(() => {
    if (isSoloMode || !roomRef.current) return;
    setIsWatchingStream(true);
    streamManagerRef.current?.startViewing();
  }, [isSoloMode]);

  const leaveScreenShare = useCallback(() => {
    streamManagerRef.current?.stopViewing(true);
    setIsWatchingStream(false);
  }, []);

  const toastValue = useMemo<ToastContextValue>(() => ({ toasts }), [toasts]);
  const reactionsValue = useMemo<ReactionsContextValue>(
    () => ({ floatingReactions, reactionsMuted, setReactionsMuted }),
    [floatingReactions, reactionsMuted]
  );

  const value = useMemo<RoomContextValue>(
    () => ({
      bootstrapping,
      endpointConfig,
      health,
      checkingBackend,
      wakingBackend,
      backendReachable,
      recentRooms,
      isSoloMode,
      room,
      me,
      token,
      wsStatus,
      clockOffsetMs,
      reactionsMuted,
      setReactionsMuted,
      pauseRequestNotice,
      dismissPauseRequest,
      tiebreakAnimation,
      lobbyOpen,
      lobbyCancelable,
      lobbyInitialTab,
      lobbyPrefillCode,
      lobbyPrefillInviteKey,
      inviteKey,
      openSwitchRoomModal,
      closeLobbyModal,
      viewMode,
      setViewMode,
      slideIndex,
      setSlideIndex,
      jumpToMovieSlide,
      followingSpotlight,
      setFollowingSpotlight,
      activeReviewMovieId,
      setActiveReviewMovieId,
      showToast,
      updateBackendApiUrl,
      removeRecentRoom,
      ensureInviteKey,
      rotateInviteKey,
      retryBackendCheck,
      createRoom,
      joinRoom,
      hasSavedRoomSession,
      reenterSavedRoom,
      enterSoloMode,
      hostAuth,
      hostLeave,
      updateSettings,
      toggleWatched,
      toggleSeenBefore,
      updateLoki,
      addCustomMovie,
      deleteMovie,
      searchTmdb,
      searchCatalog,
      openVoting,
      revealVoting,
      tiebreakVoting,
      resetVoting,
      castVote,
      removeVote,
      startWatchSession,
      setWatchReady,
      startWatchCountdown,
      controlWatchPlayback,
      finishWatchSession,
      sendPauseRequest,
      sendReaction,
      updateSpotlight,
      upsertReview,
      deleteReview,
      fetchPodium,
      exportBackup,
      importBackup,
      streamState,
      streamSetupOpen,
      setStreamSetupOpen,
      isBroadcasting,
      isWatchingStream,
      streamViewerStatus,
      localMediaStream,
      remoteMediaStream,
      startScreenShare,
      switchScreenShare,
      updateScreenShareQuality,
      getStreamLiveStats,
      stopScreenShare,
      joinScreenShare,
      leaveScreenShare,
    }),
    [
      bootstrapping,
      endpointConfig,
      health,
      checkingBackend,
      wakingBackend,
      backendReachable,
      recentRooms,
      isSoloMode,
      room,
      me,
      token,
      wsStatus,
      clockOffsetMs,
      reactionsMuted,
      pauseRequestNotice,
      dismissPauseRequest,
      tiebreakAnimation,
      lobbyOpen,
      lobbyCancelable,
      lobbyInitialTab,
      lobbyPrefillCode,
      lobbyPrefillInviteKey,
      inviteKey,
      openSwitchRoomModal,
      closeLobbyModal,
      viewMode,
      slideIndex,
      jumpToMovieSlide,
      followingSpotlight,
      activeReviewMovieId,
      showToast,
      updateBackendApiUrl,
      removeRecentRoom,
      ensureInviteKey,
      rotateInviteKey,
      retryBackendCheck,
      createRoom,
      joinRoom,
      hasSavedRoomSession,
      reenterSavedRoom,
      enterSoloMode,
      hostAuth,
      hostLeave,
      updateSettings,
      toggleWatched,
      toggleSeenBefore,
      updateLoki,
      addCustomMovie,
      deleteMovie,
      searchTmdb,
      searchCatalog,
      openVoting,
      revealVoting,
      tiebreakVoting,
      resetVoting,
      castVote,
      removeVote,
      startWatchSession,
      setWatchReady,
      startWatchCountdown,
      controlWatchPlayback,
      finishWatchSession,
      sendPauseRequest,
      sendReaction,
      updateSpotlight,
      upsertReview,
      deleteReview,
      fetchPodium,
      exportBackup,
      importBackup,
      streamState,
      streamSetupOpen,
      isBroadcasting,
      isWatchingStream,
      streamViewerStatus,
      localMediaStream,
      remoteMediaStream,
      startScreenShare,
      switchScreenShare,
      updateScreenShareQuality,
      getStreamLiveStats,
      stopScreenShare,
      joinScreenShare,
      leaveScreenShare,
    ]
  );

  return (
    <RoomContext.Provider value={value}>
      <ReactionsContext.Provider value={reactionsValue}>
        <ToastContext.Provider value={toastValue}>{children}</ToastContext.Provider>
      </ReactionsContext.Provider>
    </RoomContext.Provider>
  );
}
