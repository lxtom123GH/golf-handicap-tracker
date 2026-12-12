import { test, expect } from '@playwright/test';
import { findDocs, readDoc } from '../helpers/emulator.js';
import { DENY_EXTERNAL_PROXY } from '../helpers/e2e-safety.js';
import { play, setup } from './driver.js';
import { checkQueue } from './queue.js';
import { savedCard } from './rounds.js';

const read = page => page.evaluate(() => JSON.parse(localStorage.golf_round_state));
const tap = (page, action, player = 0) => play(page, { action, player });
const card = (uid, gross) => ({
    uid, scores: { 1: 4, 2: 4, 3: 4, 4: 4, 5: 5, 6: 4, 7: 3, 8: 4, 9: gross }, putts: {},
});

async function startNine(page, guests = []) {
    const uids = await setup(page, { mode: 'simple', start: 1, guests });
    await tap(page, 'start');
    for (let hole = 1; hole <= 9; hole++) {
        if (hole > 1) await tap(page, 'next');
        for (const player of uids.keys()) await tap(page, 'par', player);
    }
    return uids;
}

// Live rounds are local. Fork one real nine once, then sign in independently.
// No shared storage, auth state, worker, Firestore cache or mutation queue.
for (const offline of [false, true]) {
    test(`two devices edit one card · ${offline ? 'offline save arrives last' : 'simultaneous saves'}`, async ({ page, browser }) => {
        const [uid] = await startNine(page);
        const live = await read(page);
        const id = `${live.activeRoundId}_${uid}`;
        const { email } = await readDoc(`users/${uid}`);
        const device = await browser.newContext({ proxy: DENY_EXTERNAL_PROXY });
        try {
            const peer = await device.newPage();
            await peer.goto('/');
            await peer.locator('#auth-email').fill(email);
            await peer.locator('#auth-password').fill('e2e-password-1');
            await peer.evaluate(round => localStorage.setItem('golf_round_state', JSON.stringify(round)), live);
            await peer.locator('#btn-login').click();
            await expect(peer.locator('#oncourse-hub')).toBeVisible();
            expect((await read(peer)).activeRoundId).toBe(live.activeRoundId);
            if (offline) await device.setOffline(true);
            await Promise.all([tap(page, '+'), tap(peer, '-')]);
            const clients = [[page, 4], [peer, 2]];
            for (const [client, score] of clients) {
                await expect(client.locator('.oc-score-value')).toHaveText(String(score));
                await tap(client, 'finish');
            }
            const rounds = () => findDocs('whs_rounds', 'uid', uid);
            if (offline) {
                await tap(peer, 'save');
                await expect(peer.locator('#locker-room-err')).toContainText('pending');
                await checkQueue(peer, { input: { action: 'save' }, live, group: [card(uid, 2)] });
                expect(await rounds()).toEqual([]);
                await tap(page, 'save');
                await expect.poll(rounds).toMatchObject([{ _id: id, ...savedCard(card(uid, 4)) }]);
                await device.setOffline(false);
            } else {
                await Promise.all([tap(page, 'save'), tap(peer, 'save')]);
            }
            for (const [client, score] of clients) {
                await expect(client.locator('#locker-room-msg')).toContainText('Successfully', { timeout: 30_000 });
                await checkQueue(client);
                const backup = await client.evaluate(() => JSON.parse(localStorage[Object.keys(localStorage)
                    .find(k => k.startsWith('round_backup_'))]));
                expect(backup).toMatchObject({ roundId: live.activeRoundId, players: [{ uid, scores: card(uid, score).scores }] });
            }
            const docs = await rounds();
            const winner = docs[0].holeScores[8].gross;
            expect(offline ? [2] : [2, 4]).toContain(winner);
            expect(docs).toMatchObject([{ _id: id, uid, ...savedCard(card(uid, winner)) }]);
            const { scoreVersions, lastScoreWrite } = docs[0];
            console.log(`Hole 9 cloud winner ${winner}, saved versions ${Object.keys(scoreVersions || {}).length}`);
            expect(Object.values(scoreVersions || {}).map(v => v[8].gross).sort()).toEqual([2, 4]);
            expect(scoreVersions[lastScoreWrite]).toEqual(docs[0].holeScores);
            const difference = `Hole 9 now ${winner}, previously ${6 - winner}`;
            for (const [client, score] of clients) {
                const warning = client.locator('#locker-score-changes');
                await expect(warning).toBeVisible();
                await expect(warning).toContainText(score === winner ? 'This save' : 'Another save');
                await expect(warning).toContainText(difference);
            }
            await page.locator('#btn-post-home').click();
            await page.locator('.tab-btn[data-target="tab-whs"]').click();
            await page.reload();
            const history = page.locator('#history-tbody .round-score-changes');
            await expect(history).toBeVisible();
            await expect(history).toContainText(difference);
        } finally {
            await device.close();
        }
    });
}

test('two scoring tabs see corrections, preserve other holes and retire the card together', async ({ page, context }) => {
    const [uid] = await startNine(page);
    const peer = await context.newPage();
    await peer.goto('/');
    await expect(peer.locator('#oncourse-hub')).toBeVisible();
    await tap(page, '+');
    await expect(peer.locator('.oc-score-value')).toHaveText('4');
    await expect(peer.locator('#oc-score-change')).toContainText('Hole 9 now 4, previously 3');
    await tap(peer, '-');
    await expect(page.locator('.oc-score-value')).toHaveText('3');
    await expect(page.locator('#oc-score-change')).toContainText('Hole 9 now 3, previously 4');

    await peer.locator('#btn-oc-prev-hole').click();
    await Promise.all([tap(page, '+'), tap(peer, '+')]);
    const both = { ...card(uid, 4).scores, 8: 5 };
    await expect.poll(async () => (await read(page)).liveRoundGroups[0].scores).toEqual(both);
    // Review reads each tab's live group. Changing holes first could hide
    // a stale view by reconciling it with the shared snapshot on navigation.
    const scores = Object.values(both);
    for (const client of [page, peer]) {
        await client.locator('#btn-oc-more').click();
        await client.locator('#btn-oc-finish').click();
        await expect(client.locator('#sum-total-shots')).toHaveText(String(scores.reduce((a, b) => a + b)));
        await client.locator('#btn-oc-edit-review').click();
        const rendered = client.locator('#oc-detailed-tbody tr td:nth-child(2)');
        await expect(rendered.first()).toBeVisible();
        await expect(rendered).toHaveText(scores.map(String));
        await client.locator('#btn-detailed-done').click();
    }
    await tap(page, 'save');
    await expect.poll(() => findDocs('whs_rounds', 'uid', uid))
        .toMatchObject([savedCard({ ...card(uid, 4), scores: both })]);
    await page.locator('#btn-post-home').click();
    await expect(peer.locator('#oncourse-hub')).toBeHidden();
    await peer.reload();
    await expect(peer.locator('#oncourse-setup')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('golf_round_state'))).toBeNull();
});

test('leaving the locker preserves a later correction in the scoring tab', async ({ page, context }) => {
    const [uid] = await startNine(page);
    const peer = await context.newPage();
    await peer.goto('/');
    await expect(peer.locator('#oncourse-hub')).toBeVisible();
    await tap(page, 'save');
    await expect(page.locator('#locker-room-msg')).toContainText('Successfully');
    await tap(peer, '+');
    await expect(peer.locator('.oc-score-value')).toHaveText('4');
    const alerts = [];
    page.on('dialog', async dialog => {
        alerts.push(dialog.message());
        await dialog.accept();
    });
    await page.locator('#btn-post-home').click();
    expect(await peer.evaluate(() => JSON.parse(localStorage.getItem('golf_round_state'))?.liveRoundGroups[0].scores[9])).toBe(4);
    expect(alerts).toEqual([expect.stringContaining('Another tab changed')]);
    await tap(peer, 'save');
    await expect(peer.locator('#locker-score-changes')).toContainText('Hole 9 now 4, previously 3');
    await expect.poll(() => findDocs('whs_rounds', 'uid', uid)).toMatchObject([savedCard(card(uid, 4))]);
    await peer.locator('#btn-post-home').click();
    expect(await page.evaluate(() => localStorage.getItem('golf_round_state'))).toBeNull();
});
