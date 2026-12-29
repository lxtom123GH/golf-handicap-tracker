import { test, expect } from '@playwright/test';
import { registerAndVerifySignup, seedPreapprovedEmail, throwawayEmail } from './helpers/emulator.js';

test.use({ viewport: { width: 375, height: 667 } });

test('singles explains the social allocation and scores the ninth shot', async ({ page }, info) => {
    const email = throwawayEmail('singles');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Jo');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    await page.locator('.tab-btn[data-target="tab-oncourse"]').click();
    await page.locator('#btn-round-18').click();
    await page.locator('#oc-course-select').selectOption('Keperra - Old (1-18)');
    await page.locator('#btn-oc-add-player').click();
    await page.locator('#oc-guest-name').fill('Sam');
    await page.locator('#btn-oc-add-guest').click();
    const boxes = page.locator('.player-hc-input');
    await expect(boxes).toHaveCount(2);
    await boxes.first().fill('-2');
    await boxes.first().blur();
    await boxes.last().fill('7');
    await boxes.last().blur();
    await page.locator('#oc-side-game').selectOption('matchplay');
    await page.locator('#btn-oc-setup-fast-card').click();
    await page.locator('#btn-oc-start').click();

    // Both score four on stroke index 9. Sam receives a shot only under the singles rule.
    const plus = page.locator('#oc-group-scores .btn-grid-plus');
    await expect(plus).toHaveCount(2);
    for (const button of await plus.all()) {
        for (let n = 0; n < 4; n++) await button.click();
    }
    const label = 'Sam gets 9 shots. Using the card’s stroke index. Match Index unavailable.';
    await page.locator('#btn-oc-more').click();
    await page.locator('[data-sub="leaderboard"]').click();
    const panel = page.locator('#oc-side-game-panel');
    await expect(panel).toContainText('Social match');
    await expect(panel).toContainText('Sam 1 UP thru 1');
    await expect(panel).toContainText(label);
    await panel.scrollIntoViewIfNeeded();
    await expect(panel).toBeInViewport({ ratio: 1 });
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.reload();
    const fast = page.locator('#oc-fast-standings');
    await expect(fast).toContainText('Social match');
    await expect(fast).toContainText('Sam 1 UP thru 1');
    await expect(fast).toContainText(label);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('golf_round_state'))
        .liveRoundGroups.map(p => [p.dailyHandicap, p.scores[1]]))).toEqual([[-2, 4], [7, 4]]);
    await fast.scrollIntoViewIfNeeded();
    await expect(fast).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath('singles.png'), scale: 'css' });
});
