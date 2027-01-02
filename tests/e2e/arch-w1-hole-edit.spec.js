// Wave 1 characterisation: a hole edit followed at once by losing the page,
// a genuinely full device, and double taps, in the real build.
// "CURRENT FAULT" pins what happens today; its test.fail twin states the
// wanted outcome. tests/unit/arch-w1-hole-edit.test.js holds the finer cases.
import { test, expect } from '@playwright/test';
import { findDocs, pinLegacyShotEntry } from './helpers/emulator.js';
import { KEY, cardScores, resumeRound, signUp, snapshot } from './helpers/arch-w1.js';

// The size fixes what lies under each button for the double-tap cases.
test.use({ serviceWorkers: 'block', viewport: { width: 412, height: 839 } });
test.describe.configure({ timeout: 120_000 });

const plus = (page, row = 0) => page.locator('#oc-group-scores .btn-grid-plus').nth(row);

/**
 * Tap `selector`, read the device in that same turn, then reload with no grace
 * period. `soon` is the device once the tap's own promises have run, before any
 * timer or event; null means nothing had changed by then.
 */
async function tapAndReload(page, selector) {
    const stored = page.waitForEvent('console', m => m.text().startsWith('W1 '));
    const later = page.waitForEvent('console', m => m.text().startsWith('W1-soon '));
    const loaded = page.waitForEvent('load');
    await page.evaluate(([selector, key]) => {
        const before = localStorage.getItem(key);
        document.querySelector(selector).click();
        console.log('W1 ' + localStorage.getItem(key));
        location.reload();
        void (async () => {
            for (let i = 0; i < 100 && localStorage.getItem(key) === before; i++) await null;
            const now = localStorage.getItem(key);
            console.log('W1-soon ' + (now === before ? null : now));
        })();
    }, [selector, KEY]);
    const sameTurn = JSON.parse((await stored).text().slice(3));
    const soon = JSON.parse((await later).text().slice(8));
    await loaded;
    await expect(plus(page)).toBeVisible({ timeout: 20_000 });
    return { sameTurn, soon };
}

for (const route of ['normal card', 'Fast card', 'Review']) {
    test(`${route}: the edit is on the device in the same turn and survives an immediate reload and close`, async ({ page, context }) => {
        const uid = await signUp(page);
        await resumeRound(page, uid);
        if (route === 'Fast card') {
            await page.locator('#btn-oc-fast-card').click();
            await expect(page.locator('body')).toHaveClass(/fast-card/);
            await expect(page.locator('#oc-group-scores .oc-stats-row').first()).toBeHidden();
        }
        let selector = '#oc-group-scores .btn-grid-plus';
        async function prepare(tab) {
            if (route !== 'Review') return;
            await tab.locator('#btn-oc-more').click();
            await tab.locator('#btn-oc-finish').click();
            await tab.locator('#btn-oc-edit-review').click();
            await tab.locator('#oc-detailed-tbody tr').first().click();
            await tab.locator('#oc-hole-editor-modal [onclick="adjustEditorField(\'score\', 1)"]').click();
            selector = '#btn-editor-save';
        }
        await prepare(page);
        const { sameTurn } = await tapAndReload(page, selector);
        expect(sameTurn.liveRoundGroups.map(p => p.scores)).toEqual([{ 1: 1 }, {}]);
        expect(await cardScores(page)).toEqual([1, 0]);

        await prepare(page);
        await page.evaluate(selector => document.querySelector(selector).click(), selector);
        await page.close();
        const reopened = await context.newPage();
        await reopened.goto('/');
        await expect(plus(reopened)).toBeVisible({ timeout: 20_000 });
        expect(await cardScores(reopened)).toEqual([2, 0]);
        // A hole edit is a device write only: the server hears about the round at Finish.
        expect(await findDocs('whs_rounds', 'uid', uid)).toEqual([]);
    });
}

const openShot = async page => {
    await page.locator('#btn-oc-track-shot').click();
    await expect(page.locator('#oncourse-wizard')).toBeVisible();
};
const pickPutter = async page => {
    await page.locator('#bag-buttons-grid .club-all-btn').click();
    await page.locator('#bag-buttons-grid .club-grid-panel button[data-val="Putter"]').click();
};
/** Save a plan for shot 1 on the shot screen, then open it again with Track. */
async function reopenPlan(page) {
    await openShot(page);
    const canvas = page.locator('#shot-line-canvas');
    await expect(canvas).toHaveAttribute('data-start', /.+/, { timeout: 15_000 });
    await canvas.scrollIntoViewIfNeeded();
    const box = await canvas.boundingBox();
    const at = (type, y, buttons) => canvas.dispatchEvent(type, {
        pointerId: 41, pointerType: 'touch', isPrimary: true, button: 0, buttons, clientX: box.x + box.width / 2, clientY: box.y + box.height * y,
    });
    await at('pointerdown', 0.85, 1);
    for (let y = 0.8; y > 0.35; y -= 0.05) await at('pointermove', y, 1);
    await at('pointerup', 0.35, 0);
    await page.locator('#btn-save-plan').click();
    await expect(page.locator('#oncourse-wizard')).toBeHidden();
    await openShot(page);
}
/** No screen lists logged shots, so this opens one through the app's own handle. */
async function reopenLogged(page) {
    await openShot(page);
    await page.locator('#btn-save-shot-final').click();
    await expect(page.locator('#oncourse-wizard')).toBeHidden();
    const [{ id }] = (await snapshot(page)).currentHoleShots;
    await page.evaluate(id => window.loadExistingShotData(id), id);
    await expect(page.locator('#btn-wizard-delete')).toBeVisible();
}
const LOG = '#btn-save-shot-final', DELETE = '#btn-wizard-delete';
const shotTaps = {
    'a new shot saved': { open: openShot, tap: LOG, before: [0, 0], after: [1, 1] },
    'a saved plan reopened and logged': { open: reopenPlan, tap: LOG, before: [1, 0], after: [1, 1], shot: { planned: false } },
    'a saved plan reopened and deleted': { open: reopenPlan, tap: DELETE, before: [1, 0], after: [0, 0] },
    'a logged shot edited (opened by the app handle, no screen does)': {
        open: async page => { await reopenLogged(page); await pickPutter(page); }, tap: LOG, before: [1, 1], after: [1, 1], shot: { club: 'Putter' },
    },
    'a logged shot deleted (opened by the app handle, no screen does)': { open: reopenLogged, tap: DELETE, before: [1, 1], after: [0, 0] },
};
// The device only: whether the server also gets it after such a reload is a race (see below).
for (const [name, { open, tap, before, after, shot }] of Object.entries(shotTaps)) {
    test(`${name}: the real button stores it just after the click turn, before any timer, and it survives an immediate reload`, async ({ page }) => {
        await pinLegacyShotEntry(page);
        page.on('dialog', dialog => void dialog.accept());
        const uid = await signUp(page);
        await resumeRound(page, uid, { mode: 'detailed' });
        await open(page);
        const counts = state => [state.currentHoleShots.length, state.liveRoundGroups[0].scores[1] ?? 0];
        const { sameTurn, soon } = await tapAndReload(page, tap);
        expect(counts(sameTurn)).toEqual(before);
        expect(soon).not.toBeNull();
        const kept = await snapshot(page);
        expect(counts(kept)).toEqual(after);
        if (shot) {
            expect(sameTurn.currentHoleShots[0]).not.toMatchObject(shot);
            expect(kept.currentHoleShots[0]).toMatchObject(shot);
        }
        expect(await cardScores(page)).toEqual([after[1], 0]);
        expect(kept.liveRoundGroups[1].scores).toEqual({});
    });
}

test('a full device: the golfer is told, the tap stays on screen, and the next tap after space returns saves it', async ({ page }) => {
    const uid = await signUp(page);
    await resumeRound(page, uid);
    const dialogs = [];
    page.on('dialog', dialog => { dialogs.push(dialog.message()); void dialog.accept(); });
    // Fill the browser's own quota to the last character.
    await page.evaluate(() => {
        for (let size = 1 << 20, n = 0; size >= 1;) {
            try { localStorage.setItem('filler' + n, 'x'.repeat(size)); n++; } catch { size >>= 1; }
        }
    });
    for (let i = 0; i < 12; i++) await plus(page).click();
    expect(dialogs.length).toBeGreaterThan(0);
    expect(new Set(dialogs)).toEqual(new Set([expect.stringContaining("phone's storage is full")]));
    expect(await cardScores(page)).toEqual([12, 0]);
    expect((await snapshot(page)).liveRoundGroups[0].scores[1] ?? 0).toBeLessThan(12);

    await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('filler')).forEach(k => localStorage.removeItem(k)));
    await plus(page, 1).click();
    expect((await snapshot(page)).liveRoundGroups.map(p => p.scores[1])).toEqual([12, 1]);
    await page.reload();
    await expect(plus(page)).toBeVisible({ timeout: 20_000 });
    expect(await cardScores(page)).toEqual([12, 1]);
});

/** Two quick presses at the middle of `selector`, wherever the second one lands. */
async function doubleTap(page, selector) {
    await expect(page.locator(selector)).toBeInViewport({ ratio: 1 });
    const box = await page.locator(selector).boundingBox();
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
}
async function openHole1InReview(page) {
    await page.locator('#btn-oc-more').click();
    await page.locator('#btn-oc-finish').click();
    await page.locator('#btn-oc-edit-review').click();
    await page.locator('#oc-detailed-tbody tr').first().click();
    await page.locator('#oc-hole-editor-modal [onclick="adjustEditorField(\'penalties\', 1)"]').click();
}
const allScores = async page => (await snapshot(page)).liveRoundGroups.map(p => p.scores);

test('double taps count once on Log shot and Review Save, + counts both, and no other hole changes', async ({ page }) => {
    await pinLegacyShotEntry(page);
    const uid = await signUp(page);
    const roundId = await resumeRound(page, uid, { mode: 'detailed' });
    await plus(page, 1).dblclick();
    expect(await cardScores(page)).toEqual([0, 2]);
    expect(await allScores(page)).toEqual([{}, { 1: 2 }]);

    await openShot(page);
    await doubleTap(page, LOG);
    await expect(page.locator('#oncourse-wizard')).toBeHidden();
    await page.keyboard.press('Escape'); // closes what the second tap opens today
    await expect(page.locator('#big-numbers-view')).toBeHidden();
    expect((await cardScores(page))[0]).toBe(1);
    expect(await allScores(page)).toEqual([{ 1: 1 }, { 1: 2 }]);
    expect((await snapshot(page)).currentHoleShots).toHaveLength(1);
    await expect.poll(async () => (await findDocs('shots', 'roundId', roundId)).length).toBe(1);

    await openHole1InReview(page);
    await doubleTap(page, '#btn-editor-save');
    await page.waitForTimeout(500);
    expect(await allScores(page)).toEqual([{ 1: 2 }, { 1: 2 }]);
});

// A screen fault, not an owner decision: the golfer pressed one button, it did
// its job, and the same gesture then worked a control they could not see. No
// choice of rule asks for that. No score changes in these three cases.
const DOUBLE_TAP_FAULTS = {
    'Log shot opens Big numbers': {
        act: async page => { await openShot(page); await doubleTap(page, LOG); },
        read: async page => ({ bigNumbers: await page.locator('#big-numbers-view').isVisible() }),
        today: { bigNumbers: true }, wanted: { bigNumbers: false }, scores: { 1: 1 },
    },
    'Review Save opens the editor of another hole': {
        act: async page => { await openHole1InReview(page); await doubleTap(page, '#btn-editor-save'); },
        read: async page => ({ editor: await page.locator('#oc-hole-editor-modal').isVisible() ? await page.locator('#hole-editor-title').innerText() : 'closed' }),
        today: { editor: 'Hole 27 Editor' }, wanted: { editor: 'closed' }, scores: { 1: 1 },
    },
    'Log shot on the play map moves the round to the next hole': {
        map: true,
        act: async page => { await openShot(page); await doubleTap(page, LOG); },
        read: async page => ({ hole: (await snapshot(page)).currentHole }),
        today: { hole: 2 }, wanted: { hole: 1 }, scores: { 1: 1 },
    },
};
for (const [name, { map, act, read, today, wanted, scores }] of Object.entries(DOUBLE_TAP_FAULTS)) {
    test.describe(`the second tap of a double tap on ${name}`, () => {
        let seen;
        test.beforeEach(async ({ page }) => {
            if (map) await page.addInitScript(() => localStorage.setItem('golf.shotEntry', 'map'));
            else await pinLegacyShotEntry(page);
            const uid = await signUp(page);
            await resumeRound(page, uid, { mode: 'detailed', playMode: map ? 'on' : 'off' });
            if (map) await expect(page.locator('body')).toHaveClass(/play-quick/, { timeout: 15_000 });
            await act(page);
            await page.waitForTimeout(500);
            expect(await allScores(page)).toEqual([scores, {}]); // the first tap did its job, once
            seen = await read(page);
        });
        test('CURRENT FAULT: it does', () => {
            expect(seen).toEqual(today);
        });
        test('it does nothing', () => {
            expect(Object.keys(seen)).toEqual(Object.keys(wanted));
            test.fail();
            expect(seen).toEqual(wanted);
        });
    });
}

// Fault 2 by real taps: on the play map, hole out, then tap Track again before
// the card moves on by itself 600 ms after the putt.
test.describe('Track tapped within 600 ms of logging a holed putt', () => {
    let scores, stored, shots;
    test.beforeEach(async ({ page }) => {
        await page.addInitScript(() => localStorage.setItem('golf.shotEntry', 'map'));
        const uid = await signUp(page);
        const roundId = await resumeRound(page, uid, { mode: 'detailed', playMode: 'on' });
        await expect(page.locator('body')).toHaveClass(/play-quick/, { timeout: 15_000 });
        await page.locator('#btn-oc-track-shot').tap();
        await page.locator('#bag-buttons-grid .club-row .club-chip').first().tap();
        await page.locator(LOG).tap();
        await expect(page.locator('#oncourse-wizard')).toBeHidden();
        await page.locator('#btn-oc-track-shot').tap();
        await pickPutter(page);
        await page.locator('#section-putting-outcome [data-val="Holed"]').tap();
        await page.locator(LOG).tap();
        await page.locator('#btn-oc-track-shot').tap();
        // The tap was in time: the card had not moved on yet.
        expect((await snapshot(page)).currentHole).toBe(1);
        await expect.poll(async () => (await snapshot(page)).currentHole).toBe(2);
        await page.waitForTimeout(500);
        // A fix may close the shot screen when the hole changes; then there is nothing to log.
        const open = await page.locator('#oncourse-wizard').isVisible();
        if (open) await page.locator(LOG).tap();
        await expect(page.locator('#oncourse-wizard')).toBeHidden();
        const onServer = async () => (await findDocs('shots', 'roundId', roundId)).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
        await expect.poll(async () => (await onServer()).length).toBe(open ? 3 : 2);
        shots = (await onServer()).map(s => s.hole);
        scores = await cardScores(page);
        stored = (await allScores(page))[0];
        expect(stored[1]).toBeGreaterThan(0);
    });
    test('CURRENT FAULT: the next shot is stored on the holed-out hole and its stroke lands on the next one', () => {
        expect(shots).toEqual([1, 1, 1]);
        expect(stored).toEqual({ 1: 2, 2: 1 });
        expect(scores).toEqual([1, 0]); // hole 2's card shows a stroke nobody played there
    });
    test('every hole scores exactly the shots stored for it', () => {
        const byShot = shots.reduce((sum, hole) => ({ ...sum, [hole]: (sum[hole] ?? 0) + 1 }), {});
        test.fail();
        expect(stored).toEqual(byShot);
    });
});

/**
 * Out of coverage, log a shot (or undo one the server already has) and lose the
 * page a second later; then reopen with coverage and let the queue drain.
 * Reloading inside the save itself is a race, so it is reported, not asserted.
 */
for (const change of ['log', 'undo']) {
    test(`${change === 'log' ? 'a shot logged' : 'an Undo made'} out of coverage reaches the server after a reload`, async ({ page }) => {
        await pinLegacyShotEntry(page);
        const uid = await signUp(page);
        const roundId = await resumeRound(page, uid, { mode: 'detailed' });
        const serverShots = async () => (await findDocs('shots', 'roundId', roundId)).map(s => s._id).sort();
        const logNext = async () => {
            await page.locator('#btn-oc-track-shot').click();
            await page.locator('#btn-save-shot-final').click();
            await expect(page.locator('#oncourse-wizard')).toBeHidden();
        };
        if (change === 'undo') {
            await logNext();
            await expect.poll(async () => (await serverShots()).length).toBe(1);
        }
        await page.context().setOffline(true);
        if (change === 'undo') await page.locator('.undo-card-btn').click();
        else await logNext();
        await page.waitForTimeout(1000);
        const before = await serverShots();
        expect(before).toHaveLength(change === 'undo' ? 1 : 0);
        await page.goto('about:blank');
        await page.context().setOffline(false);
        await page.goto('/');
        await expect(plus(page)).toBeVisible({ timeout: 20_000 });
        const kept = (await snapshot(page)).currentHoleShots.map(s => s.id);
        expect(kept).toHaveLength(change === 'undo' ? 0 : 1);
        expect(await cardScores(page)).toEqual([kept.length, 0]);
        await expect.poll(serverShots, { timeout: 20_000 }).toEqual(kept);
    });
}

test('CURRENT, POLICY OPEN: a shot the device kept but the server never got is not sent again', async ({ page }) => {
    await pinLegacyShotEntry(page);
    const uid = await signUp(page);
    // The state left when the page goes before the SDK has queued the shot.
    const roundId = await resumeRound(page, uid, { mode: 'detailed', shots: [{ id: `lost-${uid}`, hole: 1, shotNumber: 1, club: 'Driver' }] });
    const serverShots = async () => (await findDocs('shots', 'roundId', roundId)).map(s => s.shotNumber);
    expect(await cardScores(page)).toEqual([1, 0]);
    await page.locator('#btn-oc-track-shot').click();
    await page.locator('#btn-save-shot-final').click();
    await expect.poll(serverShots, { timeout: 20_000 }).toEqual([2]);
    await page.reload();
    await expect(plus(page)).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(5000);
    expect((await snapshot(page)).currentHoleShots.map(s => s.shotNumber)).toEqual([1, 2]);
    expect(await serverShots()).toEqual([2]);
});
