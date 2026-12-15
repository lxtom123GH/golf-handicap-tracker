// Late starts keep course-hole scoring keys while navigation wraps in play order.
import { test, expect } from '@playwright/test';
import { seedPreapprovedEmail, throwawayEmail, verifyEmulatorEmail, findDocs } from './helpers/emulator.js';

const PASSWORD = 'e2e-password-1';
const GPS = { latitude: -27.4112, longitude: 152.9524, accuracy: 40 };

test.beforeEach(({}, testInfo) => {
    test.skip(!['phone', 'iphone-se'].includes(testInfo.project.name), 'phone layouts only');
});

async function openSetup(page, prefix) {
    await page.addInitScript(() => localStorage.setItem('golf.shotEntry', 'map'));
    await page.context().setGeolocation(GPS);
    const email = throwawayEmail(prefix);
    await seedPreapprovedEmail(email);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Hole Order');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page.locator('#auth-pending')).toBeVisible({ timeout: 20_000 });
    await verifyEmulatorEmail(email);
    await page.locator('#btn-check-email').click();
    await expect(page.locator('#main-app')).toBeVisible({ timeout: 20_000 });
    await page.locator('.tab-btn[data-target="tab-oncourse"]').click();
    return email;
}

async function startNorthNine(page, prefix, startHole = 1) {
    const email = await openSetup(page, prefix);
    await page.locator('#btn-mode-detailed').click();
    await page.locator('#btn-round-9').click();
    await page.locator('#oc-course-select').selectOption({ label: 'Keperra – North Course (9 holes)' });
    await expect(page.locator('#oc-start-hole option')).toHaveCount(9);
    await page.locator('#oc-start-hole').selectOption(String(startHole));
    await page.locator('#btn-oc-start').click();
    await expect(page.locator('#oncourse-hub')).toBeVisible({ timeout: 15_000 });
    await page.evaluate(() => document.querySelector('.firebase-emulator-warning')?.remove());
    await expect(page.locator('body')).toHaveClass(/play-quick/, { timeout: 15_000 });
    // #203: North nine tee signs read 10-18; round hole N shows as Hole N + 9.
    await expect(page.locator('#oc-hole-display')).toHaveText(`Hole ${startHole + 9}`);
    await expect(page.locator('#oc-play-map canvas')).toHaveAttribute('data-hole', String(startHole + 9));
    return email;
}

test('the map hole chip opens the existing 9-hole jumper and jumps to hole 4 without a shot', async ({ page }) => {
    await startNorthNine(page, 'hole-chip-jump');
    const holeChip = page.locator('#btn-play-hole');
    await expect(holeChip).toBeVisible();
    const vp = page.viewportSize();
    for (const id of ['btn-play-hole', 'btn-play-settings']) {
        const box = await page.locator(`#${id}`).boundingBox();
        expect(box.height, id).toBeGreaterThanOrEqual(44);
        expect(box.y, id).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height, id).toBeLessThanOrEqual(vp.height);
        expect(box.x + box.width, id).toBeLessThanOrEqual(vp.width);
        expect(await page.evaluate(({ id, x, y }) => {
            const target = document.getElementById(id);
            const hit = document.elementFromPoint(x, y);
            return hit === target || target.contains(hit);
        }, { id, x: box.x + box.width / 2, y: box.y + box.height / 2 })).toBe(true);
    }
    await holeChip.click();
    const jumper = page.locator('#hole-jumper-container');
    await expect(jumper).toBeVisible();
    await expect(jumper.locator('button')).toHaveCount(9);
    await page.getByRole('button', { name: 'Go to hole 13' }).click();
    await expect(page.locator('#oc-hole-display')).toHaveText('Hole 13');
    await expect(holeChip).toHaveText('Hole 13 ▾');
    await expect(page.locator('#oc-play-map canvas')).toHaveAttribute('data-hole', '13');
    await expect(page.locator('#oc-group-scores .oc-score-value').first()).toHaveText('0');
    await expect(page.locator('#btn-quick-undo')).toBeDisabled();
    await expect(page.locator('#play-quick-hint')).toContainText('Shot 1');
});

test('starting late wraps to hole 1 and keeps scores on course-hole keys', async ({ page }) => {
    test.setTimeout(90_000);
    const email = await startNorthNine(page, 'hole-chip-order', 8);
    const score = page.locator('#oc-group-scores .compact-score-card').first();
    await score.locator('.btn-grid-plus').click();
    await expect(score.locator('.oc-score-value')).toHaveText('1');
    await page.locator('#btn-oc-next-hole').click();
    await expect(page.locator('#oc-hole-display')).toHaveText('Hole 18');
    await expect(page.locator('#oc-play-map canvas')).toHaveAttribute('data-hole', '18');
    await score.locator('.btn-grid-plus').click();
    await page.locator('#btn-oc-next-hole').click();
    await expect(page.locator('#oc-hole-display')).toHaveText('Hole 10');
    await expect(page.locator('#oc-play-map canvas')).toHaveAttribute('data-hole', '10');
    await score.locator('.btn-grid-plus').click();
    await expect(score.locator('.oc-score-value')).toHaveText('1');
    const round = await page.evaluate(() => JSON.parse(localStorage.getItem('golf_round_state')));
    expect(round.currentRoundStartHole).toBe(8);
    expect(round.currentHole).toBe(1);
    expect(round.liveRoundGroups[0].scores).toMatchObject({ 1: 1, 8: 1, 9: 1 });

    // A fresh boot must restore the route as well as the displayed hole.
    await page.reload();
    await expect(page.locator('#main-app')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('body')).toHaveClass(/play-quick/);
    await page.evaluate(() => document.querySelector('.firebase-emulator-warning')?.remove());
    await expect(page.locator('#oc-hole-display')).toHaveText('Hole 10');
    await expect(score.locator('.oc-score-value')).toHaveText('1');
    await page.locator('#btn-oc-prev-hole').click();
    await expect(page.locator('#oc-hole-display')).toHaveText('Hole 18');
    await expect(score.locator('.oc-score-value')).toHaveText('1');
    await page.locator('#btn-oc-next-hole').click();
    for (let hole = 2; hole <= 7; hole++) {
        await page.locator('#btn-oc-next-hole').click();
        await expect(page.locator('#oc-hole-display')).toHaveText(`Hole ${hole + 9}`);
        for (let stroke = 0; stroke < hole; stroke++) await score.locator('.btn-grid-plus').click();
    }
    await expect(page.locator('#btn-oc-next-hole')).toHaveText('Finish ✓');
    // Exercise the More/Finish hit targets on both phone layouts too.
    await page.locator('#btn-oc-more').click();
    await page.locator('#btn-oc-finish').click();
    await expect(page.locator('#oc-finish-modal')).toBeVisible();
    await expect(page.locator('#sum-total-shots')).toHaveText('30');
    await page.locator('#btn-oc-save-whs').click();

    const [user] = await findDocs('users', 'email', email);
    let saved;
    await expect.poll(async () => {
        [saved] = await findDocs('whs_rounds', 'uid', user._id);
        return !!saved;
    }, { timeout: 15_000 }).toBe(true);
    expect(saved).toMatchObject({ holesPlayed: 9, totalGross: 30,
        rating: round.currentRoundRatings.rating, slope: round.currentRoundRatings.slope });
    expect(saved.holeScores.map(({ h, gross, par }) => ({ h, gross, par }))).toEqual(
        [1, 2, 3, 4, 5, 6, 7, 1, 1].map((gross, index) => ({
            h: index + 1, gross, par: round.currentCoursePars[index],
        })),
    );
});

test('Sandgate from 10: both laps of a shared green stay distinct through reload and WHS save', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    // Scratch on the larger layout; an awarded stroke on the smaller one.
    const dailyHandicap = testInfo.project.name === 'phone' ? 0 : 6;
    const email = await openSetup(page, 'repeat-nine');
    await page.locator('#btn-mode-simple').click();
    await page.locator('#btn-round-18').click();
    // Sandgate's published 18 is in COURSE_DATA, but not yet listed in the
    // live picker. Supply only the missing option; use the real app thereafter.
    await page.locator('#oc-course-select').evaluate(sel => sel.add(new Option('Sandgate GC (1-18)', 'Sandgate GC (1-18)')));
    await page.locator('#oc-course-select').selectOption({ label: 'Sandgate GC (1-18)' });
    await page.locator('#oc-start-hole').selectOption({ label: 'Hole 10' });
    await page.getByRole('spinbutton', { name: 'Daily Handicap override' }).fill(String(dailyHandicap));
    await page.locator('#btn-oc-start').click();
    await expect(page.locator('#oncourse-hub')).toBeVisible({ timeout: 15_000 });
    await page.evaluate(() => document.querySelector('.firebase-emulator-warning')?.remove());
    const card = page.locator('#oc-group-scores .compact-score-card').first();
    const score = card.locator('.oc-score-value');
    const label = page.locator('#oc-hole-display');
    for (const h of [10, 11, 12, 13, 14, 15, 16, 17, 18, 1, 2, 3, 4, 5, 6, 7, 8, 9]) {
        await expect(label).toHaveText('Hole ' + h);
        await expect(score).toHaveText('0');
        const strokes = h === 1 ? 5 : h === 10 ? 6 : 2;
        for (let i = 0; i < strokes; i++) await card.locator('.btn-grid-plus').click();
        await expect(score).toHaveText(String(strokes));
        if (h === 1) {
            await page.reload();
            await expect(page.locator('#oncourse-hub')).toBeVisible({ timeout: 20_000 });
            await page.evaluate(() => document.querySelector('.firebase-emulator-warning')?.remove());
            await expect(label).toHaveText('Hole 1');
            await expect(score).toHaveText('5');
            const round = await page.evaluate(() => JSON.parse(localStorage.getItem('golf_round_state')));
            expect(round.currentRoundStartHole).toBe(10);
            expect(round.liveRoundGroups[0].scores).toMatchObject({ 1: 5, 10: 6 });
            await page.locator('#btn-oc-more').click();
            await page.locator('#btn-oc-review-round').click();
            const rows = page.locator('#review-round-modal tbody tr');
            await expect(rows.nth(0).locator('td').first()).toHaveText('1');
            await expect(rows.nth(9).locator('td').first()).toHaveText('10');
            // The same green has a different par (5 vs 4) and SI (17 vs 5).
            await expect(rows.nth(0).locator('td').nth(4)).toHaveText('2');
            await expect(rows.nth(9).locator('td').nth(2)).toHaveText('6');
            await expect(rows.nth(9).locator('td').nth(4)).toHaveText(dailyHandicap === 0 ? '0' : '1');
            await page.locator('#btn-close-review').click();
        }
        if (h !== 9) await page.locator('#btn-oc-next-hole').click();
    }
    await expect(page.locator('#btn-oc-next-hole')).toContainText('Finish');
    await page.locator('#btn-oc-more').click();
    await page.locator('#btn-oc-finish').click();
    const totalStableford = dailyHandicap === 0 ? 65 : 71;
    await expect(page.locator('#sum-total-shots')).toHaveText('43');
    await expect(page.locator('#sum-total-points')).toHaveText(String(totalStableford));
    await page.locator('#btn-oc-save-whs').click();
    const [user] = await findDocs('users', 'email', email);
    let saved;
    await expect.poll(async () => {
        [saved] = await findDocs('whs_rounds', 'uid', user._id);
        return !!saved;
    }, { timeout: 15_000 }).toBe(true);
    expect(saved).toMatchObject({ holesPlayed: 18, totalGross: 43, totalStableford, dailyHandicap, notCounting: false });
    expect(saved.holeScores.map(({ h, gross, par }) => [h, gross, par])).toEqual(
        [5, 4, 4, 4, 3, 4, 3, 5, 4, 4, 4, 4, 4, 3, 5, 3, 5, 4]
            .map((par, i) => [i + 1, i === 0 ? 5 : i === 9 ? 6 : 2, par]),
    );
});
