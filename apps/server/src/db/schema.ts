export const SCHEMA_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS rooms (
    code TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    host_pin_hash TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    lock_progress INTEGER NOT NULL DEFAULT 0,
    blind_voting INTEGER NOT NULL DEFAULT 0,
    target_date TEXT NOT NULL,
    loki_mode TEXT NOT NULL DEFAULT 'full',
    voting_status TEXT NOT NULL DEFAULT 'closed',
    voting_blind INTEGER NOT NULL DEFAULT 0,
    voting_winner_movie_id TEXT,
    voting_tied_ids_json TEXT NOT NULL DEFAULT '[]',
    spotlight_active INTEGER NOT NULL DEFAULT 0,
    spotlight_movie_id TEXT,
    spotlight_host_id TEXT,
    spotlight_updated_at INTEGER NOT NULL DEFAULT 0,
    invite_key TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS participants (
    id TEXT PRIMARY KEY,
    room_code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
    nickname TEXT NOT NULL,
    avatar_color TEXT NOT NULL,
    is_host INTEGER NOT NULL DEFAULT 0,
    last_seen_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  )`,

  `CREATE INDEX IF NOT EXISTS idx_participants_room_code ON participants(room_code)`,

  `CREATE TABLE IF NOT EXISTS room_movies (
    room_code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
    id TEXT NOT NULL,
    order_str TEXT NOT NULL,
    title TEXT NOT NULL,
    short_title TEXT NOT NULL,
    year TEXT NOT NULL,
    minutes INTEGER NOT NULL,
    short_minutes INTEGER,
    is_loki INTEGER NOT NULL DEFAULT 0,
    is_custom INTEGER NOT NULL DEFAULT 0,
    universe TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    poster_url TEXT,
    tmdb_id INTEGER,
    media_type TEXT,
    palette_json TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT 'custom',
    sort_index INTEGER NOT NULL,
    PRIMARY KEY (room_code, id)
  )`,

  `CREATE TABLE IF NOT EXISTS watched_items (
    room_code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
    movie_id TEXT NOT NULL,
    by_participant_id TEXT NOT NULL,
    by_name TEXT NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY (room_code, movie_id)
  )`,

  `CREATE TABLE IF NOT EXISTS loki_episodes (
    room_code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
    episode_id TEXT NOT NULL,
    watched INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (room_code, episode_id)
  )`,

  `CREATE TABLE IF NOT EXISTS seen_before (
    room_code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
    movie_id TEXT NOT NULL,
    participant_id TEXT NOT NULL,
    PRIMARY KEY (room_code, movie_id, participant_id)
  )`,

  `CREATE TABLE IF NOT EXISTS votes (
    room_code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
    participant_id TEXT NOT NULL,
    movie_id TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (room_code, participant_id)
  )`,

  `CREATE TABLE IF NOT EXISTS reviews (
    room_code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
    movie_id TEXT NOT NULL,
    participant_id TEXT NOT NULL,
    participant_name TEXT NOT NULL,
    stars INTEGER NOT NULL,
    comment TEXT NOT NULL DEFAULT '',
    has_spoilers INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (room_code, movie_id, participant_id)
  )`,

  `CREATE TABLE IF NOT EXISTS watch_sessions (
    room_code TEXT PRIMARY KEY REFERENCES rooms(code) ON DELETE CASCADE,
    movie_id TEXT NOT NULL,
    status TEXT NOT NULL,
    started_by_participant_id TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    ready_ids_json TEXT NOT NULL DEFAULT '[]',
    countdown_seconds INTEGER,
    countdown_target_ms INTEGER,
    anchor_position_sec REAL NOT NULL DEFAULT 0,
    anchor_server_ms INTEGER NOT NULL,
    paused_by_name TEXT,
    pause_reason TEXT,
    updated_at INTEGER NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS activity_events (
    id TEXT PRIMARY KEY,
    room_code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
    type TEXT NOT NULL,
    actor_name TEXT NOT NULL,
    summary TEXT NOT NULL,
    movie_id TEXT,
    created_at INTEGER NOT NULL
  )`,

  `CREATE INDEX IF NOT EXISTS idx_activity_room_created ON activity_events(room_code, created_at DESC)`,
];
