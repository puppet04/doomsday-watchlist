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

    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('renders HostPanel dark Date/Time picker, Travar Progresso tooltip & LiveStreamPanel P2P/DRM notices', async () => {
    const snap = createInitialSoloSnapshot('HostStreamTester');
    snap.code = 'STRM1';

    localStorage.clear();
    localStorage.setItem('doomsday_last_room_v1', 'STRM1');
    localStorage.setItem(
      'doomsday_session_v1:STRM1',
      JSON.stringify({
        roomCode: 'STRM1',
        token: 'signed-test-token',
        participantId: snap.participants[0]!.id,
        nickname: 'HostStreamTester',
      })
    );

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/health')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            serverTime: Date.now(),
            dbMode: 'sqlite',
            persistent: true,
            ephemeralWarning: false,
            tmdbEnabled: false,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/api/rooms/STRM1/invite')) {
        return new Response(JSON.stringify({ inviteKey: 'abc-invite-123' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/rooms/STRM1')) {
        return new Response(JSON.stringify({ room: snap, serverTime: Date.now() }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    // Open HostPanel Título & Data Alvo -> confirm HTML5 dark date & time pickers (no raw ISO field)
    const metaBtn = await screen.findByRole('button', { name: /título & data alvo/i });
    fireEvent.click(metaBtn);
    const dateInput = screen.getByLabelText(/data da meta/i);
    const timeInput = screen.getByLabelText(/horário \(brasília\)/i);
    expect(dateInput).toHaveAttribute('type', 'date');
    expect(timeInput).toHaveAttribute('type', 'time');
    expect(screen.getByText(/horário de brasília/i)).toBeInTheDocument();

    // Travar Progresso explains itself on hover/tooltip
    const lockLabel = screen.getByText(/travar progresso/i).closest('label');
    expect(lockLabel).toHaveAttribute('title', expect.stringMatching(/apenas o host/i));

    // Open Transmitir Tela -> confirm 6-viewer P2P warning & DRM hardware acceleration notice
    const streamBtn = screen.getByRole('button', { name: /transmitir tela/i });
    fireEvent.click(streamBtn);
    expect(screen.getByText(/máx\. 6 espectadores/i)).toBeInTheDocument();
    expect(screen.getByText(/usar aceleração gráfica quando disponível/i)).toBeInTheDocument();

    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('blocks ?api= overrides on production domains, hides Host PIN on Join tab by default, and handles WebRTC audio fallback + sequential tracks', async () => {
    const { resolveBackendConfig } = await import('../src/api/config');
    const { WebRtcScreenStreamManager } = await import(
      '../src/features/watch-party/webrtcStreamManager'
    );

    // 1. Production domain ignores malicious ?api= parameter and does not persist to localStorage
    localStorage.clear();
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        ...originalLocation,
        hostname: 'puppet04.github.io',
        origin: 'https://puppet04.github.io',
        search: '?sala=DOOM1&api=https://evil-stealer.example',
      },
    });
    try {
      const prodCfg = resolveBackendConfig();
      expect(prodCfg.apiBaseUrl).not.toBe('https://evil-stealer.example');
      expect(localStorage.getItem('doomsday_custom_api_url_v1')).toBeNull();
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: originalLocation,
      });
    }

    // 2. LobbyModal clears PIN when switching from Create to Join and hides #lobby-pin by default on Join
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/health')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            serverTime: Date.now(),
            dbMode: 'sqlite',
            persistent: true,
            ephemeralWarning: false,
            tmdbEnabled: false,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    window.history.replaceState({}, '', '/');
    try {
      render(<App />);
      const createPin = await screen.findByLabelText(/pin do host/i);
      fireEvent.change(createPin, { target: { value: '9988' } });
      expect((createPin as HTMLInputElement).value).toBe('9988');

      fireEvent.click(screen.getByRole('tab', { name: /entrar na sala/i }));
      expect(screen.queryByLabelText(/pin do host/i)).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /sou o criador da sala/i }));
      const joinPin = screen.getByLabelText(/pin do host/i) as HTMLInputElement;
      expect(joinPin.value).toBe('');
    } finally {
      window.history.replaceState({}, '', '/');
      localStorage.clear();
      vi.unstubAllGlobals();
    }

    // 3. WebRtcScreenStreamManager falls back to video-only on NotReadableError audio failure and emits distinct MediaStreams
    const fakeVideoTrack = {
      id: 'v1',
      kind: 'video',
      contentHint: '',
      addEventListener: vi.fn(),
      stop: vi.fn(),
    };
    const fakeAudioTrack = {
      id: 'a1',
      kind: 'audio',
      stop: vi.fn(),
    };
    const getDisplayMediaMock = vi
      .fn()
      .mockRejectedValueOnce(
        Object.assign(new Error('Could not start audio source'), { name: 'NotReadableError' })
      )
      .mockResolvedValueOnce({
        getTracks: () => [fakeVideoTrack],
        getVideoTracks: () => [fakeVideoTrack],
        getAudioTracks: () => [],
      });

    class FakeMediaStream {
      readonly tracks: unknown[];
      constructor(tracks: unknown[] = []) {
        this.tracks = tracks;
      }
      getTracks() {
        return this.tracks;
      }
    }
    class FakePeerConnection {
      static lastInstance: FakePeerConnection | null = null;
      ontrack: ((evt: { track?: unknown; streams?: unknown[] }) => void) | null = null;
      onicecandidate: ((evt: { candidate: null }) => void) | null = null;
      onconnectionstatechange: (() => void) | null = null;
      remoteDescription: unknown = null;
      connectionState = 'new';
      constructor() {
        FakePeerConnection.lastInstance = this;
      }
      async setRemoteDescription(desc: unknown) {
        this.remoteDescription = desc;
      }
      async createAnswer() {
        return { type: 'answer', sdp: 'v=0\r\nfake' };
      }
      async setLocalDescription() {}
      async addIceCandidate() {}
      close() {}
    }

    vi.stubGlobal('MediaStream', FakeMediaStream);
    vi.stubGlobal('RTCPeerConnection', FakePeerConnection);
    vi.stubGlobal('navigator', {
      ...navigator,
      mediaDevices: { getDisplayMedia: getDisplayMediaMock },
    });

    try {
      const sentWs: unknown[] = [];
      const emittedRemoteStreams: unknown[] = [];
      const warnings: string[] = [];

      const mgr = new WebRtcScreenStreamManager({
        sendWs: (evt) => sentWs.push(evt),
        onLocalStreamChange: vi.fn(),
        onRemoteStreamChange: (s) => emittedRemoteStreams.push(s),
        onViewerStateChange: vi.fn(),
        onHostStreamEndedUnexpectedly: vi.fn(),
        onWarning: (msg) => warnings.push(msg),
        onError: vi.fn(),
      });

      await mgr.startHosting('720p30', true);
      expect(getDisplayMediaMock).toHaveBeenCalledTimes(2);
      expect(warnings).toHaveLength(1);
      expect(sentWs).toContainEqual({
        type: 'stream:start',
        payload: { quality: '720p30', hasAudio: false },
      });

      await mgr.handleSignal('host1', 'stream-1', { kind: 'offer', sdp: 'v=0\r\noffer' });
      const pc = FakePeerConnection.lastInstance!;
      pc.ontrack?.({ track: fakeAudioTrack, streams: [] });
      pc.ontrack?.({ track: fakeVideoTrack, streams: [] });
      expect(emittedRemoteStreams).toHaveLength(2);
      expect(emittedRemoteStreams[0]).not.toBe(emittedRemoteStreams[1]);
      mgr.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
