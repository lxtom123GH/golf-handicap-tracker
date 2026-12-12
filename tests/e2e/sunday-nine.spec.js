import { expect, test } from '@playwright/test';
import { seedPreapprovedEmail, throwawayEmail, registerAndVerifySignup, findDocs, seedHandicapByEmail, seedStrategyPeriodsByEmail, writeDocFields } from './helpers/emulator.js';

const west = 'Keperra – West Course (9 holes)';
const state = page => page.evaluate(() => JSON.parse(localStorage.getItem('golf_round_state')));

async function setUpWest(page) {
    const email = throwawayEmail('play-home');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Sunday');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    await seedHandicapByEmail(email, 18);
    await page.locator('.tab-btn[data-target="tab-whs"]').click();
    const play = page.locator('#btn-home-play');
    await expect(play).toHaveText('Set up a round');
    await play.click();
    await page.locator('#btn-mode-simple').click();
    await page.locator('#btn-round-9').click();
    await page.locator('#oc-course-select').selectOption(west);
    await page.locator('#oc-tee-select').selectOption('Blue (Men)');
    await page.locator('#oc-handicap-category').selectOption('men');
    return email;
}

test('Home replays West with its late start and guest, then resumes the same card', async ({ page, context }) => {
    let failures = 0;
    await context.route('**/courses/keperra.json', route => { failures++; return route.abort(); });
    const email = await setUpWest(page);
    await seedStrategyPeriodsByEmail(email, [{ name: 'DECADE (Fawcett)', start: '2020-01-01', end: null }]);
    const play = page.locator('#btn-home-play');
    await page.locator('#oc-start-hole').selectOption('8');
    await page.locator('#oc-guest-name').fill('Sam');
    await page.locator('#btn-oc-add-guest').click();
    await expect(page.locator('#oc-players-list')).toContainText('Sam');
    await page.locator('#btn-oc-start').click();
    await expect(page.locator('#oc-play-map canvas')).toHaveAttribute('data-hole', '26');
    expect(failures).toBeGreaterThan(0);
    page.once('dialog', dialog => dialog.accept());
    await page.locator('#btn-oc-more').click();
    await page.locator('#btn-oc-exit').click();
    await expect(page.locator('#oncourse-setup')).toBeVisible();
    await page.reload();
    await expect(page.locator('#main-app')).toBeVisible({ timeout: 20_000 });
    await page.locator('.tab-btn[data-target="tab-whs"]').click();
    await expect(page.locator('#home-course')).toHaveText('Keperra – West Course');
    await expect(page.locator('#home-details')).toHaveText('Blue (Men) tees · 9 holes · Simple');
    await expect(page.locator('#home-hole')).toHaveText('Start hole 8 (club hole 26)');
    await expect(page.locator('#home-players')).toContainText('You, Sam (guest)');
    await expect(page.locator('#home-maps')).toHaveText('All 9 maps ✓');
    await expect(page.locator('#home-handicap')).toContainText('Gross scoring only');
    await expect(play).toHaveText('Start round');
    await play.click();
    await expect(page.locator('#oc-hole-display')).toHaveText('Hole 8');
    const first = await state(page);
    expect(first.liveRoundGroups).toHaveLength(2);
    expect(first.currentRoundStartHole).toBe(8);
    await page.locator('.is-primary .btn-grid-plus').click();
    await page.locator('#btn-oc-more').click();
    await page.locator('#btn-oc-home').click();
    await expect(play).toHaveText('Resume round');
    await expect(page.locator('#btn-home-setup')).toBeHidden();
    await page.locator('#btn-strategy-banner-manage').click();
    await expect(page.locator('#tab-insights')).toBeVisible();
    await page.locator('.tab-btn[data-target="tab-whs"]').click();
    await expect(play).toHaveText('Resume round');
    await play.click();
    await expect(page.locator('.tabs-container')).toBeHidden();
    await expect(page.locator('.is-primary .oc-score-value')).toHaveText('1');
    expect((await state(page)).activeRoundId).toBe(first.activeRoundId);

    expect(first.liveRoundGroups[0].dailyHandicap).toBeNull();
});

test('a rated eight-hole card keeps its actual scores and stays out of pairing', async ({ page }) => {
    const email = await setUpWest(page);
    await expect(page.locator('#oc-dh-value')).toHaveText('10');
    await page.locator('#btn-oc-start').click();
    for (let h = 1; h <= 8; h++) {
        await expect(page.locator('#oc-hole-display')).toHaveText(`Hole ${h}`);
        await page.locator('.is-primary .btn-grid-par').click();
        if (h < 8) await page.locator('#btn-oc-next-hole').click();
    }
    await page.locator('#btn-oc-more').click();
    await page.locator('#btn-oc-finish').click();
    await expect(page.locator('#oc-finish-holes-warn')).toContainText("won't pair");
    await page.locator('#btn-oc-save-whs').click();
    await expect(page.locator('#locker-room-note')).toContainText('8 of 9');
    const [user] = await findDocs('users', 'email', email);
    await expect.poll(async () => (await findDocs('whs_rounds', 'uid', user._id))[0]).toMatchObject({
        holesPlayed: 9, dailyHandicap: 10, totalGross: 32, adjustedGross: 32, notCounting: true,
        holeScores: [4,4,4,4,5,4,3,4].map((gross, i) => ({ h: i + 1, gross })),
        notCountingReason: expect.stringContaining('8 of 9'),
    });
    await page.locator('#btn-post-home').click();
    await page.locator('.tab-btn[data-target="tab-whs"]').click();
    await expect(page.locator('#history-tbody')).toContainText('Incomplete nine');
    await expect(page.locator('#history-tbody .toggle-count-btn')).toHaveCount(0);
});

test('a partial past nine retains the hole entered in the form', async ({ page }) => {
    const email = await setUpWest(page);
    const [user] = await findDocs('users', 'email', email);
    await writeDocFields(`users/${user._id}/private/handicap`, {
        indexHistory: [{ date: '2026-01-01T09:00:00', index: '18.0' }],
    });
    await page.locator('#btn-oc-log-past-round').click();
    await page.locator('#course-select').selectOption(`${west}|Blue (Men)`);
    await page.locator('#entry-handicap-category').selectOption('men');
    await page.locator('#date').fill('2026-09-01');
    await page.locator('.hole-score-input').nth(7).fill('5');
    await expect(page.locator('#score')).toHaveValue('5');
    await page.locator('#add-round-form button[type="submit"]').click();
    await expect(page.locator('#round-save-toast')).toContainText('1 of 9');
    await expect.poll(async () => (await findDocs('whs_rounds', 'uid', user._id))[0]).toMatchObject({
        holesPlayed: 9, totalGross: 5, adjustedGross: 5, notCounting: true, holeScores: [{ h: 8, gross: 5 }],
    });
});
