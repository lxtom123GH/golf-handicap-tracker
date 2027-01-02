// Wave 1 characterisation: what the locker room claims about an ordinary round
// while the server is slow, silent or refusing, set against what the device and
// the server hold at that moment. No competition is linked in any case here.
//
// "CURRENT FAULT" pins what happens today; the test.fail twin states the wanted
// outcome and only expects failure from the line where it is declared.
import { test, expect } from '@playwright/test';
import { findDocs, pinLegacyShotEntry, readDoc } from './helpers/emulator.js';
import { cardScores, resumeRound, signUp, snapshot } from './helpers/arch-w1.js';

test.use({ serviceWorkers: 'block' });
test.describe.configure({ timeout: 120_000 });

const WRITES = '**/*Firestore/Write/**';

/** Hold every Firestore write while the browser still reports itself online. */
async function holdWrites(context) {
    const gate = Promise.withResolvers();
    const handler = async route => { await gate.promise; await route.continue().catch(() => {}); };
    await context.route(WRITES, handler);
    return async () => { await context.unroute(WRITES, handler); gate.resolve(); };
}

/** Sign in and resume a fully scored solo nine. 23 a hole with no Daily Handicap is 207, which the rules refuse. */
async function readyToSave(page, { refused = false } = {}) {
    const uid = await signUp(page);
    const roundId = await resumeRound(page, uid, { guest: false, hole: 9, mode: refused ? 'detailed' : 'simple', gross: refused ? 23 : 4, dailyHandicap: refused ? null : 7 });
    return { uid, roundId };
}

async function save(page) {
    await page.locator('#btn-oc-more').click();
    await page.locator('#btn-oc-finish').click();
    await page.locator('#btn-oc-save-whs').click();
    await expect(page.locator('#oc-locker-room')).toBeVisible();
}

/** The claim on screen, the device backup, and the server's copy, read together. */
async function facts(page, { uid, roundId }) {
    const shown = async id => (await page.locator(id).isVisible()) ? (await page.locator(id).innerText()).replace(/\s+/g, ' ').trim() : '';
    const device = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('round_backup_')).map(k => JSON.parse(localStorage.getItem(k))));
    return {
        heading: await shown('#locker-room-msg'),
        warning: await shown('#locker-room-err'),
        backups: device.map(b => ({ roundId: b.roundId, synced: b.synced })),
        onServer: await readDoc(`whs_rounds/${roundId}_${uid}`) !== null,
    };
}
const backup = (round, synced) => [{ roundId: round.roundId, synced }];

test('slow answer: the screen says saved locally until the server has the round, then saved', async ({ page, context }) => {
    const round = await readyToSave(page);
    const release = await holdWrites(context);
    await save(page);
    await page.waitForTimeout(3000);
    expect(await facts(page, round)).toMatchObject({ heading: 'Round Saved Locally', onServer: false });
    await release();
    await expect(page.locator('#locker-room-msg')).toHaveText('Round Saved Successfully', { timeout: 60_000 });
    expect(await facts(page, round)).toEqual({ heading: 'Round Saved Successfully', warning: '', backups: backup(round, true), onServer: true });
    expect(await findDocs('whs_rounds', 'uid', round.uid)).toHaveLength(1);
});

test.describe('online flag on, no answer ever', () => {
    let round;
    test.beforeEach(async ({ page, context }) => {
        round = await readyToSave(page);
        await holdWrites(context);
        await save(page);
        await page.waitForTimeout(15_000);
        expect(await page.evaluate(() => navigator.onLine)).toBe(true);
        expect((await facts(page, round)).onServer).toBe(false);
    });
    test('CURRENT, POLICY OPEN: "Round Saved Locally" never mentions that the cloud has not answered', async ({ page }) => {
        expect(await facts(page, round)).toMatchObject({ heading: 'Round Saved Locally', warning: '' });
    });
    test('CURRENT FAULT: the device backup is stamped synced while the server has nothing', async ({ page }) => {
        expect((await facts(page, round)).backups).toEqual(backup(round, true));
    });
    test('the device backup is not stamped synced before the server has the round', async ({ page }) => {
        const { backups } = await facts(page, round);
        expect(backups).toHaveLength(1);
        test.fail();
        expect(backups[0].synced).not.toBe(true);
    });
});

test('CURRENT, POLICY OPEN: offline flag on while writes get through, the screen first says sync is pending and the backup stays unsynced', async ({ page }) => {
    const round = await readyToSave(page);
    await page.evaluate(() => {
        Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
        window.claims = [];
        const el = document.getElementById('locker-room-err');
        new MutationObserver(() => window.claims.push(el.textContent)).observe(el, { childList: true, characterData: true, subtree: true });
    });
    await save(page);
    await expect(page.locator('#locker-room-msg')).toHaveText('Round Saved Successfully', { timeout: 30_000 });
    expect(await page.evaluate(() => window.claims)).toContain('Cloud sync is pending until you reconnect.');
    expect(await facts(page, round)).toEqual({ heading: 'Round Saved Successfully', warning: '', backups: backup(round, false), onServer: true });
});

test('out of coverage: the screen says so, and the round lands once after a reload', async ({ page, context }) => {
    const round = await readyToSave(page);
    await context.setOffline(true);
    await save(page);
    await page.waitForTimeout(1000);
    expect(await facts(page, round)).toEqual({
        heading: 'Round Saved Locally', warning: 'Cloud sync is pending until you reconnect.', backups: backup(round, false), onServer: false,
    });
    await page.goto('about:blank');
    await context.setOffline(false);
    await page.goto('/');
    await expect.poll(async () => (await facts(page, round)).onServer, { timeout: 30_000 }).toBe(true);
    expect(await findDocs('whs_rounds', 'uid', round.uid)).toHaveLength(1);
});

test('CURRENT, POLICY OPEN: after a reload a round already handed to Save reopens as a live card, with no word on whether it was saved', async ({ page, context }) => {
    const round = await readyToSave(page);
    await context.setOffline(true);
    await save(page);
    await page.waitForTimeout(1000);
    await page.goto('about:blank');
    await context.setOffline(false);
    await page.goto('/');
    await expect.poll(async () => (await facts(page, round)).onServer, { timeout: 30_000 }).toBe(true);
    await expect(page.locator('#oncourse-hub')).toBeVisible();
    await expect(page.locator('#oc-locker-room')).toBeHidden();
    expect((await snapshot(page)).activeRoundId).toBe(round.roundId);
    expect(await cardScores(page)).toEqual([4]);
    // The server has it now; the device's own record still says it does not.
    expect((await facts(page, round)).backups).toEqual(backup(round, false));
    await expect(page.locator('body')).not.toContainText(/already (sent|saved)|sent to save/i);
});

test('refused while the locker room is open: the screen says not saved and the backup is unsynced', async ({ page }) => {
    const round = await readyToSave(page, { refused: true });
    await save(page);
    await expect(page.locator('#locker-room-msg')).toHaveText('Round NOT saved to the cloud', { timeout: 30_000 });
    expect(await facts(page, round)).toEqual({
        heading: 'Round NOT saved to the cloud',
        warning: 'Could not save your round (refused). Your card is backed up on this device.',
        backups: backup(round, false), onServer: false,
    });
});

const NOT_SAVED = /not saved|could not save|refused|not confirmed/i;
for (const leave of ['returning Home', 'a reload']) {
    test.describe(`refused after ${leave}`, () => {
        let round;
        test.beforeEach(async ({ page, context }) => {
            await pinLegacyShotEntry(page);
            round = await readyToSave(page, { refused: true });
            const release = await holdWrites(context);
            await save(page);
            expect(await facts(page, round)).toMatchObject({ heading: 'Round Saved Locally', warning: '' });
            await page.waitForTimeout(1000);
            const answers = [], sent = [];
            page.on('console', m => answers.push(m.text()));
            page.on('request', r => sent.push(decodeURIComponent(r.postData() || '')));
            if (leave === 'a reload') await page.reload();
            else await page.locator('#btn-post-home').click();
            await expect(page.locator('#oc-locker-room')).toBeHidden();
            await release();
            if (leave === 'a reload') {
                // The replayed write has no listener left to log its refusal. Writes are
                // answered in order, so a later shot landing proves this one was answered.
                await expect.poll(() => sent.some(body => body.includes(`whs_rounds/${round.roundId}_${round.uid}`)), { timeout: 60_000 }).toBe(true);
                await page.locator('#btn-oc-track-shot').click();
                await page.locator('#btn-save-shot-final').click();
                await expect.poll(async () => (await findDocs('shots', 'roundId', round.roundId)).length, { timeout: 60_000 }).toBe(1);
            } else {
                await expect.poll(() => answers.some(t => /permission[-_ ]denied|insufficient permissions/i.test(t)), { timeout: 60_000 }).toBe(true);
            }
            await page.waitForTimeout(2000);
            expect((await facts(page, round)).onServer).toBe(false);
        });
        test('CURRENT FAULT: nothing on screen says the round was not saved', async ({ page }) => {
            expect(await page.locator('body').innerText()).not.toMatch(NOT_SAVED);
            // Only the page that made the save can correct its backup.
            expect((await facts(page, round)).backups).toEqual(backup(round, leave === 'a reload'));
        });
        test('the golfer is told the round was not saved', async ({ page }) => {
            const text = await page.locator('body').innerText();
            test.fail();
            expect(text).toMatch(NOT_SAVED);
        });
    });
}
