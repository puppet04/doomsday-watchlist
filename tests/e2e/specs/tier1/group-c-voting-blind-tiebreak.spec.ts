import {
  assertBlindVotingSecret,
  fetchDynamicCatalog,
  getMovieVoteCount,
  joinAsGuest,
  setupRoomWithHost,
} from '../../helpers/api-client';
import { expect, test } from '../../helpers/fixtures';
import {
  assertNoUncaughtPageErrors,
  createRoomViaUi,
  getVoteButton,
  openHostPanelIfToggleExists,
} from '../../helpers/ui-helpers';

test.describe('Tier 1 — Group C: Atomic Live Voting, Blind Mode & Tie-Breaker', () => {
  test('T1-C1: Full voting state machine (closed -> open -> revealed -> reset) with monotonic version & WS broadcasts', async ({
    api,
    wsFactory,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const m0 = catalog.movies[0]!;
    const { code, room, hostApi } = await setupRoomWithHost(api, { nickname: 'HostVote' });
    const guest = await joinAsGuest(api, code, 'GuestVote');
    const { ws: guestWs } = await wsFactory.connectAndSubscribe(code, guest.token);

    expect(room.voting.status).toBe('closed');
    let prevVersion = room.version;

    // 1. Open
    let cursor = guestWs.mark();
    const openRes = await hostApi.openVoting(code, { blind: false });
    expect(openRes.status).toBe(200);
    expect(openRes.body.voting.status).toBe('open');
    expect(openRes.body.voting.blind).toBe(false);
    expect(openRes.body.version).toBeGreaterThan(prevVersion);
    prevVersion = openRes.body.version;
    await guestWs.waitForEvent('voting:updated', (p) => p.version === prevVersion, 5_000, {
      fromIndex: cursor,
    });

    // 2. Vote
    cursor = guestWs.mark();
    const voteRes = await guest.api.castVote(code, m0.id);
    expect(voteRes.status).toBe(200);
    expect(voteRes.body.version).toBeGreaterThan(prevVersion);
    prevVersion = voteRes.body.version;
    await guestWs.waitForEvent('voting:updated', (p) => p.version === prevVersion, 5_000, {
      fromIndex: cursor,
    });

    // 3. Reveal
    cursor = guestWs.mark();
    const revealRes = await hostApi.revealVoting(code);
    expect(revealRes.status).toBe(200);
    expect(revealRes.body.voting.status).toBe('revealed');
    expect(getMovieVoteCount(revealRes.body.voting, m0.id)).toBe(1);
    expect(revealRes.body.version).toBeGreaterThan(prevVersion);
    prevVersion = revealRes.body.version;
    await guestWs.waitForEvent('voting:updated', (p) => p.version === prevVersion, 5_000, {
      fromIndex: cursor,
    });

    // 4. Reset
    cursor = guestWs.mark();
    const resetRes = await hostApi.resetVoting(code);
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.voting.status).toBe('closed');
    expect(getMovieVoteCount(resetRes.body.voting, m0.id)).toBe(0);
    expect(resetRes.body.version).toBeGreaterThan(prevVersion);
    await guestWs.waitForEvent('voting:updated', (p) => p.version === resetRes.body.version, 5_000, {
      fromIndex: cursor,
    });
  });

  test('T1-C2: Atomic single toggleable vote per participant (cast, switch, retract)', async ({
    api,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const mA = catalog.movies[0]!;
    const mB = catalog.movies[1]!;
    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'HostC2' });
    const guest = await joinAsGuest(api, code, 'GuestC2');

    expect((await hostApi.openVoting(code, { blind: false })).status).toBe(200);

    // Cast for Movie A
    const voteA = await guest.api.castVote(code, mA.id);
    expect(voteA.status).toBe(200);
    expect(getMovieVoteCount(voteA.body.voting, mA.id)).toBe(1);
    expect(getMovieVoteCount(voteA.body.voting, mB.id)).toBe(0);

    // Switch to Movie B -> Movie A drops to 0 atomically
    const voteB = await guest.api.castVote(code, mB.id);
    expect(voteB.status).toBe(200);
    expect(getMovieVoteCount(voteB.body.voting, mA.id)).toBe(0);
    expect(getMovieVoteCount(voteB.body.voting, mB.id)).toBe(1);

    // Retract vote via DELETE
    const delVote = await guest.api.removeVote(code);
    expect(delVote.status).toBe(200);
    expect(getMovieVoteCount(delVote.body.voting, mA.id)).toBe(0);
    expect(getMovieVoteCount(delVote.body.voting, mB.id)).toBe(0);
  });

  test('T1-C3: Voting open resetExistingVotes=false preserves votes while resetExistingVotes=true clears them', async ({
    api,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const mA = catalog.movies[0]!;
    const mB = catalog.movies[1]!;
    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'HostC3' });
    const guest = await joinAsGuest(api, code, 'GuestC3');

    expect((await hostApi.openVoting(code, { blind: false })).status).toBe(200);
    expect((await hostApi.castVote(code, mA.id)).status).toBe(200);
    expect((await guest.api.castVote(code, mB.id)).status).toBe(200);
    expect((await hostApi.revealVoting(code)).status).toBe(200);

    // Re-open preserving existing votes
    const preserveRes = await hostApi.openVoting(code, {
      blind: false,
      resetExistingVotes: false,
    });
    expect(preserveRes.status).toBe(200);
    expect(getMovieVoteCount(preserveRes.body.voting, mA.id)).toBe(1);
    expect(getMovieVoteCount(preserveRes.body.voting, mB.id)).toBe(1);

    expect((await hostApi.revealVoting(code)).status).toBe(200);

    // Re-open resetting existing votes
    const resetRes = await hostApi.openVoting(code, {
      blind: false,
      resetExistingVotes: true,
    });
    expect(resetRes.status).toBe(200);
    expect(getMovieVoteCount(resetRes.body.voting, mA.id)).toBe(0);
    expect(getMovieVoteCount(resetRes.body.voting, mB.id)).toBe(0);
  });

  test('T1-C4: Tie-break draw random mode resolves tie and broadcasts voting:tiebreak_draw', async ({
    api,
    wsFactory,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const mA = catalog.movies[0]!;
    const mB = catalog.movies[1]!;
    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'HostTie' });
    const guest = await joinAsGuest(api, code, 'GuestTie');
    const { ws: guestWs } = await wsFactory.connectAndSubscribe(code, guest.token);

    expect((await hostApi.openVoting(code, { blind: false })).status).toBe(200);
    expect((await hostApi.castVote(code, mA.id)).status).toBe(200);
    expect((await guest.api.castVote(code, mB.id)).status).toBe(200);
    expect((await hostApi.revealVoting(code)).status).toBe(200);

    const cursor = guestWs.mark();
    const tieRes = await hostApi.tiebreakVoting(code, { mode: 'random' });
    expect(tieRes.status).toBe(200);
    expect(new Set(tieRes.body.candidates)).toEqual(new Set([mA.id, mB.id]));
    expect(tieRes.body.candidates).toContain(tieRes.body.winnerMovieId);

    const evt = await guestWs.waitForEvent(
      'voting:tiebreak_draw',
      (p) => p.version === tieRes.body.version,
      5_000,
      { fromIndex: cursor },
    );
    expect(evt.payload.winnerMovieId).toBe(tieRes.body.winnerMovieId);
    expect(new Set(evt.payload.candidates)).toEqual(new Set([mA.id, mB.id]));
  });

  test('T1-C5: Blind Voting (Voto Secreto) hides tallies while open and restores them on reveal', async ({
    api,
    wsFactory,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const mA = catalog.movies[0]!;
    const mB = catalog.movies[1]!;
    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'HostBlind' });
    const guestA = await joinAsGuest(api, code, 'BlindA');
    const guestB = await joinAsGuest(api, code, 'BlindB');
    const { ws: guestBWs } = await wsFactory.connectAndSubscribe(code, guestB.token);

    expect((await hostApi.openVoting(code, { blind: true })).status).toBe(200);

    const cursor = guestBWs.mark();
    expect((await guestA.api.castVote(code, mA.id)).status).toBe(200);

    const blindEvt = await guestBWs.waitForEvent('voting:updated', undefined, 5_000, {
      fromIndex: cursor,
    });
    assertBlindVotingSecret(blindEvt.payload.voting, mA.id, 'GuestB WS voting:updated');

    const blindSnap = await guestB.api.getRoom(code);
    expect(blindSnap.status).toBe(200);
    assertBlindVotingSecret(blindSnap.body.room.voting, mA.id, 'GuestB REST snapshot');

    // Guest B also votes for mB, then Host reveals -> both tallies visible
    expect((await guestB.api.castVote(code, mB.id)).status).toBe(200);
    const revealCursor = guestBWs.mark();
    const revealRes = await hostApi.revealVoting(code);
    expect(revealRes.status).toBe(200);
    expect(revealRes.body.voting.status).toBe('revealed');
    expect(getMovieVoteCount(revealRes.body.voting, mA.id)).toBe(1);
    expect(getMovieVoteCount(revealRes.body.voting, mB.id)).toBe(1);

    const revealEvt = await guestBWs.waitForEvent(
      'voting:updated',
      (p) => p.voting.status === 'revealed',
      5_000,
      { fromIndex: revealCursor },
    );
    expect(getMovieVoteCount(revealEvt.payload.voting, mA.id)).toBe(1);
    expect(getMovieVoteCount(revealEvt.payload.voting, mB.id)).toBe(1);
  });

  test('T1-C6: Tie-break draw manual Host pick selects chosen tied movie and broadcasts', async ({
    api,
    wsFactory,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const mA = catalog.movies[0]!;
    const mB = catalog.movies[1]!;
    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'HostManualTie' });
    const guest = await joinAsGuest(api, code, 'GuestManualTie');
    const { ws: guestWs } = await wsFactory.connectAndSubscribe(code, guest.token);

    expect((await hostApi.openVoting(code, { blind: false })).status).toBe(200);
    expect((await hostApi.castVote(code, mA.id)).status).toBe(200);
    expect((await guest.api.castVote(code, mB.id)).status).toBe(200);
    expect((await hostApi.revealVoting(code)).status).toBe(200);

    const cursor = guestWs.mark();
    const tieRes = await hostApi.tiebreakVoting(code, { mode: 'manual', movieId: mB.id });
    expect(tieRes.status).toBe(200);
    expect(tieRes.body.winnerMovieId).toBe(mB.id);

    const evt = await guestWs.waitForEvent(
      'voting:tiebreak_draw',
      (p) => p.version === tieRes.body.version,
      5_000,
      { fromIndex: cursor },
    );
    expect(evt.payload.winnerMovieId).toBe(mB.id);
  });

  test('T1-C7: Voting UI lifecycle, Winner -> Slides jump & 2-step reset confirm', async ({
    api,
    multiBrowser,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const targetMovie = catalog.movies[0]!;

    const session = await multiBrowser.createSession({ stubTmdbImages: true });
    await createRoomViaUi(session.page, {
      nickname: 'HostVoteUi',
      pin: '2026',
    });

    await openHostPanelIfToggleExists(session.page);

    // Open voting via UI
    const openVoteBtn = session.page
      .getByRole('button', { name: /abrir vota[cç][aã]o/i })
      .first();
    await expect(openVoteBtn).toBeVisible();
    await openVoteBtn.click();

    // Cast vote on first movie via documented data-testid
    const voteBtn = getVoteButton(session.page, targetMovie.id);
    await expect(voteBtn).toBeVisible();
    await voteBtn.click();

    // Reveal voting
    const revealBtn = session.page
      .getByRole('button', { name: /revelar|encerrar.*vota[cç][aã]o/i })
      .first();
    await expect(revealBtn).toBeVisible();
    await revealBtn.click();

    // Jump from winner banner to Slides
    const jumpSlidesBtn = session.page
      .getByRole('button', { name: /slide|apresentar|ver vencedor|abrir slide/i })
      .first();
    await expect(jumpSlidesBtn).toBeVisible();
    await jumpSlidesBtn.click();
    await expect(session.page.getByText(targetMovie.title).first()).toBeVisible();

    // Return to Grid and verify 2-step reset confirmation
    await session.page.keyboard.press('Escape');
    await openHostPanelIfToggleExists(session.page);

    const resetBtn = session.page
      .getByRole('button', { name: /resetar.*vota[cç][aã]o|zerar.*votos|limpar.*votos|resetar/i })
      .first();
    await expect(resetBtn).toBeVisible();
    await resetBtn.click();

    // Step 1 should ask for confirmation rather than immediately resetting
    const confirmBtn = session.page
      .getByRole('button', { name: /confirmar|certeza|sim/i })
      .first();
    await expect(confirmBtn).toBeVisible();
    await confirmBtn.click();

    // Voting returns to closed (Open Voting button available again)
    await expect(
      session.page.getByRole('button', { name: /abrir vota[cç][aã]o/i }).first(),
    ).toBeVisible();

    assertNoUncaughtPageErrors(session);
  });
});
