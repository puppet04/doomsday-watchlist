import {
  assertBlindVotingSecret,
  fetchDynamicCatalog,
  getMovieVoteCount,
  joinAsGuest,
  setupRoomWithHost,
} from '../../helpers/api-client';
import { expect, test } from '../../helpers/fixtures';

test.describe('Tier 2 — Group C: Blind Voting Secrecy & Voting State-Machine Guards', () => {
  test('T2-C1: Blind Voting strictly omits tallies and voter choices in cross-participant REST & WS until Reveal', async ({
    api,
    wsFactory,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const secretMovie = catalog.movies[4]!;
    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'HostBlindSec' });
    const guestA = await joinAsGuest(api, code, 'SecretVoterA');
    const guestB = await joinAsGuest(api, code, 'PeekerB');

    const { ws: guestBWs } = await wsFactory.connectAndSubscribe(code, guestB.token);

    expect((await hostApi.openVoting(code, { blind: true })).status).toBe(200);

    // Guest A casts blind vote for secretMovie
    const wsCursor = guestBWs.mark();
    const voteRes = await guestA.api.castVote(code, secretMovie.id);
    expect(voteRes.status).toBe(200);

    // 1. Guest B WS voting:updated MUST NOT leak secretMovie
    const blindWsEvt = await guestBWs.waitForEvent('voting:updated', undefined, 5_000, {
      fromIndex: wsCursor,
    });
    assertBlindVotingSecret(blindWsEvt.payload.voting, secretMovie.id, 'GuestB WS voting:updated');

    // 2. Guest B REST snapshot MUST NOT leak secretMovie
    const guestBSnap = await guestB.api.getRoom(code);
    expect(guestBSnap.status).toBe(200);
    assertBlindVotingSecret(guestBSnap.body.room.voting, secretMovie.id, 'GuestB REST snapshot');

    // 3. Even Host (who did not vote for secretMovie) MUST NOT see tallies before Reveal
    const hostSnap = await hostApi.getRoom(code);
    expect(hostSnap.status).toBe(200);
    assertBlindVotingSecret(hostSnap.body.room.voting, secretMovie.id, 'Host REST snapshot');

    // 4. Reveal restores tally cleanly in BOTH REST & WS
    const revealCursor = guestBWs.mark();
    const revealRes = await hostApi.revealVoting(code);
    expect(revealRes.status).toBe(200);
    expect(revealRes.body.voting.status).toBe('revealed');
    expect(getMovieVoteCount(revealRes.body.voting, secretMovie.id)).toBe(1);

    const revealWsEvt = await guestBWs.waitForEvent(
      'voting:updated',
      (p) => p.voting.status === 'revealed',
      5_000,
      { fromIndex: revealCursor },
    );
    expect(getMovieVoteCount(revealWsEvt.payload.voting, secretMovie.id)).toBe(1);
  });

  test('T2-C2: Watched movie excluded from voting (400 MOVIE_ALREADY_WATCHED + mid-vote auto-exclusion)', async ({
    api,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const mAlreadyWatched = catalog.movies[0]!;
    const mMidWatched = catalog.movies[1]!;
    const mUnwatched = catalog.movies[2]!;

    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'HostExcl' });
    const guestA = await joinAsGuest(api, code, 'VoterExclA');
    const guestB = await joinAsGuest(api, code, 'VoterExclB');

    // Mark first movie watched before opening voting
    expect((await hostApi.setWatched(code, mAlreadyWatched.id, true)).status).toBe(200);
    expect((await hostApi.openVoting(code, { blind: false })).status).toBe(200);

    // Voting for already-watched movie rejected with 400 MOVIE_ALREADY_WATCHED
    const badVote = await guestA.api.castVote(code, mAlreadyWatched.id);
    expect(badVote.status).toBe(400);
    expect(badVote.error?.code).toBe('MOVIE_ALREADY_WATCHED');

    // Mid-vote auto-exclusion: Guest A votes mMidWatched, Guest B votes mUnwatched
    expect((await guestA.api.castVote(code, mMidWatched.id)).status).toBe(200);
    expect((await guestB.api.castVote(code, mUnwatched.id)).status).toBe(200);

    // Host marks mMidWatched watched mid-vote -> mMidWatched auto-excluded from tallies
    expect((await hostApi.setWatched(code, mMidWatched.id, true)).status).toBe(200);
    const revealRes = await hostApi.revealVoting(code);
    expect(revealRes.status).toBe(200);
    expect(getMovieVoteCount(revealRes.body.voting, mMidWatched.id)).toBe(0);
    expect(getMovieVoteCount(revealRes.body.voting, mUnwatched.id)).toBe(1);
  });

  test('T2-C3: Casting or removing vote while closed or revealed returns 400 VOTING_NOT_OPEN', async ({
    api,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const m0 = catalog.movies[0]!;
    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'HostClosedVote' });
    const guest = await joinAsGuest(api, code, 'GuestClosedVote');

    // Closed state
    const closedCast = await guest.api.castVote(code, m0.id);
    expect(closedCast.status).toBe(400);
    expect(closedCast.error?.code).toBe('VOTING_NOT_OPEN');

    const closedDel = await guest.api.removeVote(code);
    expect(closedDel.status).toBe(400);
    expect(closedDel.error?.code).toBe('VOTING_NOT_OPEN');

    // Open -> vote -> reveal -> Revealed state
    expect((await hostApi.openVoting(code, { blind: false })).status).toBe(200);
    expect((await guest.api.castVote(code, m0.id)).status).toBe(200);
    expect((await hostApi.revealVoting(code)).status).toBe(200);

    const revealedCast = await guest.api.castVote(code, m0.id);
    expect(revealedCast.status).toBe(400);
    expect(revealedCast.error?.code).toBe('VOTING_NOT_OPEN');

    const revealedDel = await guest.api.removeVote(code);
    expect(revealedDel.status).toBe(400);
    expect(revealedDel.error?.code).toBe('VOTING_NOT_OPEN');
  });

  test('T2-C4: Invalid reveal transitions return 400 INVALID_VOTING_TRANSITION', async ({ api }) => {
    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'HostTrans' });

    // Reveal while closed -> 400 INVALID_VOTING_TRANSITION
    const revealClosed = await hostApi.revealVoting(code);
    expect(revealClosed.status).toBe(400);
    expect(revealClosed.error?.code).toBe('INVALID_VOTING_TRANSITION');

    // Open -> Reveal (200) -> Reveal a second time (400 INVALID_VOTING_TRANSITION)
    expect((await hostApi.openVoting(code, { blind: false })).status).toBe(200);
    expect((await hostApi.revealVoting(code)).status).toBe(200);

    const revealTwice = await hostApi.revealVoting(code);
    expect(revealTwice.status).toBe(400);
    expect(revealTwice.error?.code).toBe('INVALID_VOTING_TRANSITION');
  });

  test('T2-C5: Invalid tie-break conditions rejected (unrevealed, clear single winner, non-tied & missing candidate)', async ({
    api,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const mA = catalog.movies[0]!;
    const mB = catalog.movies[1]!;
    const mC = catalog.movies[2]!;

    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'HostBadTie' });
    const guest = await joinAsGuest(api, code, 'GuestBadTie');

    // (a) Tie-break while closed -> 400 INVALID_VOTING_TRANSITION
    const tieClosed = await hostApi.tiebreakVoting(code, { mode: 'random' });
    expect(tieClosed.status).toBe(400);
    expect(tieClosed.error?.code).toBe('INVALID_VOTING_TRANSITION');

    // Open -> tie-break while still open (not revealed) -> 400 INVALID_VOTING_TRANSITION
    expect((await hostApi.openVoting(code, { blind: false })).status).toBe(200);
    expect((await hostApi.castVote(code, mA.id)).status).toBe(200);
    const tieOpen = await hostApi.tiebreakVoting(code, { mode: 'random' });
    expect(tieOpen.status).toBe(400);
    expect(tieOpen.error?.code).toBe('INVALID_VOTING_TRANSITION');

    // (b) Reveal single clear winner (no tie) -> tie-break rejected
    expect((await hostApi.revealVoting(code)).status).toBe(200);
    const tieNoTie = await hostApi.tiebreakVoting(code, { mode: 'random' });
    expect(tieNoTie.status).toBe(400);
    expect(tieNoTie.error?.code).toBe('INVALID_VOTING_TRANSITION');

    // (c) Create genuine 2-way tie (mA vs mB), reveal, then reject non-tied mC & unknown ID
    expect((await hostApi.openVoting(code, { blind: false, resetExistingVotes: true })).status).toBe(200);
    expect((await hostApi.castVote(code, mA.id)).status).toBe(200);
    expect((await guest.api.castVote(code, mB.id)).status).toBe(200);
    expect((await hostApi.revealVoting(code)).status).toBe(200);

    const nonTiedRes = await hostApi.tiebreakVoting(code, { mode: 'manual', movieId: mC.id });
    expect(nonTiedRes.status).toBe(400);
    expect(nonTiedRes.error?.code).toBe('INVALID_VOTING_TRANSITION');

    const missingRes = await hostApi.tiebreakVoting(code, {
      mode: 'manual',
      movieId: 'missing-movie-999',
    });
    expect([400, 404]).toContain(missingRes.status);
    expect(['MOVIE_NOT_FOUND', 'INVALID_VOTING_TRANSITION', 'VALIDATION_ERROR']).toContain(
      missingRes.error?.code,
    );
  });

  test('T2-C6: Voting for unknown movie returns 404 MOVIE_NOT_FOUND & Guest admin voting routes return 403', async ({
    api,
  }) => {
    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'HostC6' });
    const guest = await joinAsGuest(api, code, 'GuestC6');

    expect((await hostApi.openVoting(code, { blind: false })).status).toBe(200);

    const unknownVote = await guest.api.castVote(code, 'does-not-exist-999');
    expect(unknownVote.status).toBe(404);
    expect(unknownVote.error?.code).toBe('MOVIE_NOT_FOUND');

    const guestOpen = await guest.api.openVoting(code, { blind: false });
    expect(guestOpen.status).toBe(403);
    expect(guestOpen.error?.code).toBe('FORBIDDEN_HOST_ONLY');

    const guestReveal = await guest.api.revealVoting(code);
    expect(guestReveal.status).toBe(403);
    expect(guestReveal.error?.code).toBe('FORBIDDEN_HOST_ONLY');

    const guestTiebreak = await guest.api.tiebreakVoting(code, { mode: 'random' });
    expect(guestTiebreak.status).toBe(403);
    expect(guestTiebreak.error?.code).toBe('FORBIDDEN_HOST_ONLY');

    const guestReset = await guest.api.resetVoting(code);
    expect(guestReset.status).toBe(403);
    expect(guestReset.error?.code).toBe('FORBIDDEN_HOST_ONLY');
  });
});
