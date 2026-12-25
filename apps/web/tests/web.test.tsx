import { act, fireEvent, render, screen } from '@testing-library/react';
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
    expect(loaded.movies).toHaveLength(15);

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
    expect(cards).toHaveLength(14);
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
    expect(await screen.findByText(/máx\. 6 espectadores/i)).toBeInTheDocument();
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

  it('tunes WebRTC SDP & post-answer encoder parameters for Full HD 1080p30/60, stereo Opus, surfaceSwitching exclude, and live quality switching', async () => {
    const { tuneSdpForQuality, WebRtcScreenStreamManager } = await import(
      '../src/features/watch-party/webrtcStreamManager'
    );

    const sampleSdp = [
      'v=0',
      'o=- 1 2 IN IP4 127.0.0.1',
      's=-',
      't=0 0',
      'm=video 9 UDP/TLS/RTP/SAVPF 96 98',
      'c=IN IP4 0.0.0.0',
      'b=AS:1500',
      'a=rtpmap:96 H264/90000',
      'a=fmtp:96 level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f;x-google-max-bitrate=1200',
      'a=rtpmap:98 VP9/90000',
      'm=audio 9 UDP/TLS/RTP/SAVPF 111',
      'c=IN IP4 0.0.0.0',
      'a=rtpmap:111 opus/48000/2',
      'a=fmtp:111 minptime=10;useinbandfec=1',
    ].join('\r\n');

    const tuned1080p30 = tuneSdpForQuality(sampleSdp, '1080p30', 1);
    expect(tuned1080p30).toContain('b=AS:6500');
    expect(tuned1080p30).toContain('x-google-max-bitrate=6500');
    expect(tuned1080p30).toContain('x-google-start-bitrate=3500');
    expect(tuned1080p30).toContain('x-google-min-bitrate=2000');
    expect(tuned1080p30).not.toContain('x-google-max-bitrate=1200');
    expect(tuned1080p30).toContain('a=fmtp:98 x-google-start-bitrate=3500');
    expect(tuned1080p30).toContain(
      'a=fmtp:111 minptime=10;useinbandfec=1;stereo=1;sprop-stereo=1;maxaveragebitrate=128000;usedtx=0'
    );

    const tuned1080p60 = tuneSdpForQuality(sampleSdp, '1080p60', 1);
    expect(tuned1080p60).toContain('b=AS:9000');
    expect(tuned1080p60).toContain('x-google-max-bitrate=9000');

    const tunedScaled = tuneSdpForQuality(sampleSdp, '1080p60', 6);
    expect(tunedScaled).toContain('b=AS:4950');

    const applyConstraintsMock = vi.fn().mockResolvedValue(undefined);
    const fakeVideoTrack = {
      id: 'v-hd',
      kind: 'video',
      contentHint: '',
      applyConstraints: applyConstraintsMock,
      addEventListener: vi.fn(),
      stop: vi.fn(),
    };
    const fakeAudioTrack = {
      id: 'a-hd',
      kind: 'audio',
      stop: vi.fn(),
    };
    const getDisplayMediaMock = vi.fn().mockResolvedValue({
      getTracks: () => [fakeVideoTrack, fakeAudioTrack],
      getVideoTracks: () => [fakeVideoTrack],
      getAudioTracks: () => [fakeAudioTrack],
    });

    const setParametersCalls: Array<Record<string, unknown>> = [];
    class FakeHostPeerConnection {
      ontrack: ((evt: unknown) => void) | null = null;
      onicecandidate: ((evt: { candidate: null }) => void) | null = null;
      onconnectionstatechange: (() => void) | null = null;
      localDescription: { type: string; sdp: string } | null = null;
      remoteDescription: unknown = null;
      connectionState = 'new';
      private senders: Array<{
        track: { kind: string };
        getParameters: () => { encodings: Array<Record<string, unknown>> };
        setParameters: (p: Record<string, unknown>) => Promise<void>;
      }> = [];

      addTrack(track: { kind: string }) {
        const sender = {
          track,
          getParameters: () => ({ encodings: [{}] }),
          setParameters: async (p: Record<string, unknown>) => {
            setParametersCalls.push(p);
          },
        };
        this.senders.push(sender);
        return sender;
      }
      getSenders() {
        return this.senders;
      }
      getTransceivers() {
        return [];
      }
      async createOffer() {
        return { type: 'offer', sdp: sampleSdp };
      }
      async setLocalDescription(desc: { type: string; sdp: string }) {
        this.localDescription = desc;
      }
      async setRemoteDescription(desc: unknown) {
        this.remoteDescription = desc;
      }
      async addIceCandidate() {}
      close() {}
    }

    vi.stubGlobal('RTCPeerConnection', FakeHostPeerConnection);
    vi.stubGlobal('navigator', {
      ...navigator,
      mediaDevices: { getDisplayMedia: getDisplayMediaMock },
    });

    try {
      const sentWs: unknown[] = [];
      const mgr = new WebRtcScreenStreamManager({
        sendWs: (evt) => sentWs.push(evt),
        onLocalStreamChange: vi.fn(),
        onRemoteStreamChange: vi.fn(),
        onViewerStateChange: vi.fn(),
        onHostStreamEndedUnexpectedly: vi.fn(),
        onError: vi.fn(),
      });

      await mgr.startHosting('1080p30', true);
      expect(getDisplayMediaMock).toHaveBeenCalledWith(
        expect.objectContaining({
          surfaceSwitching: 'exclude',
          systemAudio: 'exclude',
        })
      );

      await mgr.handleViewerJoined('stream-hd', 'viewer-1');
      expect(sentWs).toContainEqual(
        expect.objectContaining({
          type: 'stream:signal',
          payload: expect.objectContaining({
            targetParticipantId: 'viewer-1',
            streamId: 'stream-hd',
            signal: expect.objectContaining({
              kind: 'offer',
              sdp: expect.stringContaining('b=AS:6500'),
            }),
          }),
        })
      );

      setParametersCalls.length = 0;
      await mgr.handleSignal('viewer-1', 'stream-hd', {
        kind: 'answer',
        sdp: 'v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96',
      });
      expect(setParametersCalls).toContainEqual(
        expect.objectContaining({
          degradationPreference: 'maintain-framerate',
          encodings: [
            expect.objectContaining({
              maxBitrate: 6_500_000,
              maxFramerate: 30,
              scaleResolutionDownBy: 1,
            }),
          ],
        })
      );

      setParametersCalls.length = 0;
      await mgr.updateQuality('1080p60');
      expect(applyConstraintsMock).toHaveBeenCalledWith(
        expect.objectContaining({
          width: { ideal: 1920, max: 1920 },
          height: { ideal: 1080, max: 1080 },
          frameRate: { ideal: 60, max: 60 },
        })
      );
      expect(setParametersCalls).toContainEqual(
        expect.objectContaining({
          degradationPreference: 'maintain-framerate',
          encodings: [
            expect.objectContaining({
              maxBitrate: 9_000_000,
              maxFramerate: 60,
              scaleResolutionDownBy: 1,
            }),
          ],
        })
      );

      const { scoreVideoCodecMime } = await import(
        '../src/features/watch-party/webrtcStreamManager'
      );
      expect(scoreVideoCodecMime('video/vp8', true)).toBeLessThan(
        scoreVideoCodecMime('video/h264', true)
      );
      expect(scoreVideoCodecMime('video/h264', false)).toBeLessThan(
        scoreVideoCodecMime('video/vp8', false)
      );

      mgr.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('shows Secret Wars branding, 17/12/2027 default target button, FilterBar counter, and Limpar filtros reset', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fetchMock);
    localStorage.clear();

    try {
      render(<App />);

      const soloBtn = await screen.findByRole('button', {
        name: /continuar no modo solo/i,
      });
      fireEvent.click(soloBtn);

      expect(await screen.findByText(/^watchlist colaborativa$/i)).toBeInTheDocument();
      expect(screen.queryByTestId('hero-add-movie-btn')).toBeNull();
      expect(screen.getByTestId('filterbar-add-movie-btn')).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: /adicionar filme/i })).toHaveLength(1);
      expect(screen.getByText(/horas da galera/i)).toBeInTheDocument();
      expect(screen.getByText(/mostrando 14 de 14/i)).toBeInTheDocument();

      // Open HostPanel -> verify Estreia (17/12/2027)
      fireEvent.click(await screen.findByRole('button', { name: /título & data alvo/i }));
      expect(screen.getByRole('button', { name: /estreia \(17\/12\/2027\)/i })).toBeInTheDocument();

      // Search something impossible -> empty state + Limpar filtros restores all 14
      const search = screen.getByRole('searchbox', { name: /buscar título/i });
      fireEvent.change(search, { target: { value: 'xyznonexistentmovie999' } });
      expect(screen.getByText(/mostrando 0 de 14/i)).toBeInTheDocument();

      const clearButtons = screen.getAllByRole('button', { name: /limpar filtros/i });
      expect(clearButtons.length).toBeGreaterThanOrEqual(1);
      fireEvent.click(clearButtons[0]!);
      expect(screen.getByText(/mostrando 14 de 14/i)).toBeInTheDocument();
    } finally {
      localStorage.clear();
      vi.unstubAllGlobals();
    }
  });

  it('migrates legacy Solo snapshot to Secret Wars + #14 Doomsday and supports 1-click quick add in CustomMovieModal', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fetchMock);
    localStorage.clear();

    const legacySolo = createInitialSoloSnapshot('Victor');
    legacySolo.settings.title = 'Maratona Vingadores: Doomsday (Modo Solo)';
    legacySolo.settings.targetDate = '2026-12-18T00:00:00-03:00';
    legacySolo.movies = legacySolo.movies.filter((m) => m.id !== '14');
    legacySolo.watched = { '5': { byParticipantId: 'solo-local-host', byName: 'Victor', at: Date.now() } };
    localStorage.setItem('doomsday_solo_active_v1', '1');
    localStorage.setItem('doomsday_solo_room_v1', JSON.stringify(legacySolo));

    try {
      render(<App />);

      // Migrated snapshot restores 14 titles including Vingadores: Doomsday with Loki still watched
      const cards = await screen.findAllByTestId(/^movie-card-/);
      expect(cards).toHaveLength(14);
      expect(screen.getByTestId('movie-card-14')).toBeInTheDocument();
      expect(screen.getByText(/^watchlist colaborativa$/i)).toBeInTheDocument();

      // Open CustomMovieModal from FilterBar button -> smart search & quick suggestions visible
      fireEvent.click(screen.getByTestId('filterbar-add-movie-btn'));
      expect(
        await screen.findByPlaceholderText(/letterboxd\/imdb/i)
      ).toBeInTheDocument();
      expect(screen.getByText(/sugestões rápidas \(1 clique\)/i)).toBeInTheDocument();
      expect(screen.getByText('Homem de Ferro')).toBeInTheDocument();

      // Click Adicionar on first suggestion (Homem-Aranha: Um Novo Dia)
      const addButtons = screen.getAllByRole('button', { name: /^adicionar$/i });
      fireEvent.click(addButtons[0]!);

      expect(await screen.findAllByTestId(/^movie-card-/)).toHaveLength(15);
    } finally {
      localStorage.clear();
      vi.unstubAllGlobals();
    }
  });

  it('keeps focus inside ReviewModal textarea while typing multiple characters & shows all watchers + per-person hours', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fetchMock);
    localStorage.clear();

    const snap = createInitialSoloSnapshot('checchia');
    snap.participants.push({
      id: 'friend-2',
      nickname: 'Victor',
      avatarColor: '#38bdf8',
      isHost: false,
      online: true,
      lastSeenAt: Date.now(),
    });
    snap.watched = {
      '5': { byParticipantId: 'solo-local-host', byName: 'checchia', at: Date.now() },
    };
    snap.seenBefore = {
      '5': ['solo-local-host', 'friend-2'],
    };
    localStorage.setItem('doomsday_solo_active_v1', '1');
    localStorage.setItem('doomsday_solo_room_v1', JSON.stringify(snap));

    try {
      render(<App />);
      await screen.findByTestId('movie-card-5');

      // Both watchers appear on the card chip strip and per-person hours dashboard shows 9h 40min for each
      const watchersStrip = screen.getByTestId('watchers-list-5');
      expect(watchersStrip).toHaveTextContent('checchia');
      expect(watchersStrip).toHaveTextContent('Victor');
      expect(screen.getByTestId('watcher-stat-solo-local-host')).toHaveTextContent('9h 40min');
      expect(screen.getByTestId('watcher-stat-friend-2')).toHaveTextContent('9h 40min');

      // Open ReviewModal and type consecutive characters verifying focus never drops
      fireEvent.click(screen.getByTestId('review-btn-5'));
      const textarea = (await screen.findByPlaceholderText(
        /o que achou desse filme/i
      )) as HTMLTextAreaElement;
      textarea.focus();
      expect(document.activeElement).toBe(textarea);

      for (const nextVal of ['m', 'mu', 'mui', 'muit', 'muito bom!']) {
        fireEvent.change(textarea, { target: { value: nextVal } });
        expect(document.activeElement).toBe(textarea);
        expect(textarea.value).toBe(nextVal);
      }
    } finally {
      localStorage.clear();
      vi.unstubAllGlobals();
    }
  });

  it('separates Avengers curated list from added Disney / Pixar titles using catalog tabs and sections', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fetchMock);
    localStorage.clear();

    try {
      render(<App />);
      const soloBtn = await screen.findByRole('button', {
        name: /continuar no modo solo/i,
      });
      fireEvent.click(soloBtn);

      await screen.findByTestId('catalog-tab-all');
      expect(screen.getByTestId('catalog-tab-avengers')).toHaveTextContent('14');
      expect(screen.getByTestId('catalog-tab-custom')).toHaveTextContent('0');

      // Open CustomMovieModal -> switch to Disney / Pixar quick suggestions -> add first (O Rei Leão)
      fireEvent.click(screen.getByTestId('filterbar-add-movie-btn'));
      fireEvent.click(await screen.findByTestId('suggestion-cat-disney'));
      expect(screen.getByText('O Rei Leão')).toBeInTheDocument();
      expect(screen.getByText('Toy Story')).toBeInTheDocument();

      const addButtons = screen.getAllByRole('button', { name: /^adicionar$/i });
      fireEvent.click(addButtons[0]!);

      // Todos tab shows 15 cards split into two separated headings
      expect(await screen.findAllByTestId(/^movie-card-/)).toHaveLength(15);
      expect(screen.getByRole('heading', { name: /^maratona vingadores$/i, level: 2 })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: /^adicionados pela galera$/i, level: 2 })).toBeInTheDocument();
      expect(screen.getByTestId('catalog-tab-custom')).toHaveTextContent('1');

      // Maratona Vingadores tab shows only the 14 curated items
      fireEvent.click(screen.getByTestId('catalog-tab-avengers'));
      expect(screen.getAllByTestId(/^movie-card-/)).toHaveLength(14);
      expect(screen.queryByText('O Rei Leão')).not.toBeInTheDocument();

      // Adicionados tab shows only the added Disney / Pixar title
      fireEvent.click(screen.getByTestId('catalog-tab-custom'));
      expect(screen.getAllByTestId(/^movie-card-/)).toHaveLength(1);
      expect(screen.getByText('O Rei Leão')).toBeInTheDocument();

      // Back to Todos restores both separated sections
      fireEvent.click(screen.getByTestId('catalog-tab-all'));
      expect(screen.getAllByTestId(/^movie-card-/)).toHaveLength(15);
      expect(screen.getByRole('heading', { name: /adicionados pela galera/i })).toBeInTheDocument();
    } finally {
      localStorage.clear();
      vi.unstubAllGlobals();
    }
  });

  it('auto-reconnects once on transient WebRTC viewer failure before surfacing failed state', async () => {
    vi.useFakeTimers();
    const { WebRtcScreenStreamManager } = await import(
      '../src/features/watch-party/webrtcStreamManager'
    );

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
      ontrack: ((evt: { track?: unknown; streams?: unknown[]; receiver?: Record<string, unknown> }) => void) | null = null;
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

    try {
      const sentWs: unknown[] = [];
      const states: string[] = [];

      const mgr = new WebRtcScreenStreamManager({
        sendWs: (evt) => sentWs.push(evt),
        onLocalStreamChange: vi.fn(),
        onRemoteStreamChange: vi.fn(),
        onViewerStateChange: (s) => states.push(s),
        onHostStreamEndedUnexpectedly: vi.fn(),
        onError: vi.fn(),
      });

      await mgr.handleSignal('host1', 'stream-retry', { kind: 'offer', sdp: 'v=0\r\noffer' });
      const pc1 = FakePeerConnection.lastInstance!;
      pc1.connectionState = 'failed';
      pc1.onconnectionstatechange?.();

      // First failure keeps connecting and retries stream:join after 1.2s
      expect(states[states.length - 1]).toBe('connecting');
      expect(sentWs.filter((e) => (e as { type?: string }).type === 'stream:join')).toHaveLength(0);

      await vi.advanceTimersByTimeAsync(1_250);
      expect(sentWs.filter((e) => (e as { type?: string }).type === 'stream:join')).toHaveLength(1);

      // Second failure on same stream transitions to failed
      pc1.connectionState = 'failed';
      pc1.onconnectionstatechange?.();
      expect(states[states.length - 1]).toBe('failed');

      mgr.dispose();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it('applies and removes tab-hidden-eco on root wrapper when document visibility changes', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fetchMock);
    localStorage.clear();

    const originalDescriptor = Object.getOwnPropertyDescriptor(
      Document.prototype,
      'visibilityState'
    );
    const setVisibilityState = (value: DocumentVisibilityState) => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => value,
      });
      document.dispatchEvent(new Event('visibilitychange'));
    };

    try {
      const { container } = render(<App />);
      const soloBtn = await screen.findByRole('button', {
        name: /continuar no modo solo/i,
      });
      fireEvent.click(soloBtn);
      await screen.findByTestId('filterbar-add-movie-btn');

      const root = container.firstElementChild as HTMLElement;
      expect(root).not.toHaveClass('tab-hidden-eco');

      act(() => {
        setVisibilityState('hidden');
      });
      expect(root).toHaveClass('tab-hidden-eco');

      act(() => {
        setVisibilityState('visible');
      });
      expect(root).not.toHaveClass('tab-hidden-eco');
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(document, 'visibilityState', originalDescriptor);
      } else {
        delete (document as unknown as { visibilityState?: DocumentVisibilityState })
          .visibilityState;
      }
      localStorage.clear();
      vi.unstubAllGlobals();
    }
  });
});
