// Wave 1 characterisation: a hole edit followed at once by losing the page,
// a genuinely full device, and double taps, in the real build.
// "CURRENT FAULT" pins what happens today; its test.fail twin states the
// wanted outcome. tests/unit/arch-w1-hole-edit.test.js holds the finer cases.
import { test, expect } from '@playwright/test';
import { findDocs, pinLegacyShotEntry } from './helpers/emulator.js';
import { KEY, cardScores, resumeRound, signUp, snapshot } from './helpers/arch-w1.js';

// The size fixes what lies under each button for the double-tap case.
test.use({ serviceWorkers: 'block', viewport: { width: 412, height: 839 } });
test.describe.configure({ timeout: 120_000 });

const plus = (page, row = 0) => page.locator('#oc-group-scores .btn-grid-plus').nth(row);

/** Tap `selector`, read the device in that same turn, then reload with no grace period. */
async function tapAndReload(page, selector) {
    const stored = page.waitForEvent('console', m => m.text().startsWith('W1 '));
    const loaded = page.waitForEvent('load');
    await page.evaluate(([selector, key]) => {
        document.querySelector(selector).click();
        console.log('W1 ' + localStorage.getItem(key));
        location.reload();
    }, [selector, KEY]);
    const sameTurn = JSON.parse((await stored).text().slice(3));
    await loaded;
    await expect(plus(page)).toBeVisible({ timeout: 20_000 });
    return sameTurn;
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
        const sameTurn = await tapAndReload(page, selector);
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

test('CURRENT, POLICY OPEN: double taps count once on Log shot and Review Save (+ counts both), but the second tap reaches the screen underneath', async ({ page }) => {
    await pinLegacyShotEntry(page);
    const uid = await signUp(page);
    const roundId = await resumeRound(page, uid, { mode: 'detailed' });
    await plus(page, 1).dblclick();
    expect(await cardScores(page)).toEqual([0, 2]);

    await page.locator('#btn-oc-track-shot').click();
    await expect(page.locator('#oncourse-wizard')).toBeVisible();
    const log = await page.locator('#btn-save-shot-final').boundingBox();
    await page.mouse.dblclick(log.x + log.width / 2, log.y + log.height / 2);
    await expect(page.locator('#oncourse-wizard')).toBeHidden();
    // The wizard is gone by the second tap, which lands on the distance underneath and opens Big numbers.
    await expect(page.locator('#big-numbers-view')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#big-numbers-view')).toBeHidden();
    expect((await cardScores(page))[0]).toBe(1);
    expect((await snapshot(page)).currentHoleShots).toHaveLength(1);
    await expect.poll(async () => (await findDocs('shots', 'roundId', roundId)).length).toBe(1);

    await page.locator('#btn-oc-more').click();
    await page.locator('#btn-oc-finish').click();
    await page.locator('#btn-oc-edit-review').click();
    await page.locator('#oc-detailed-tbody tr').first().click();
    await page.locator('#oc-hole-editor-modal [onclick="adjustEditorField(\'penalties\', 1)"]').click();
    await expect(page.locator('#btn-editor-save')).toBeInViewport({ ratio: 1 });
    const save = await page.locator('#btn-editor-save').boundingBox();
    await page.mouse.dblclick(save.x + save.width / 2, save.y + save.height / 2);
    // The second tap lands on the Review row underneath and opens that other hole.
    await expect(page.locator('#hole-editor-title')).toHaveText('Hole 27 Editor');
    await expect(page.locator('#oc-hole-editor-modal')).toBeVisible();
    expect((await snapshot(page)).liveRoundGroups.map(p => p.scores[1])).toEqual([2, 2]);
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
