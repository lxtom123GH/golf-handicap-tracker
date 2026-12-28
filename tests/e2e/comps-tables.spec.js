import { test, expect } from '@playwright/test';
import { seedPreapprovedEmail, throwawayEmail, registerAndVerifySignup,
    findDocs, writeDocFields } from './helpers/emulator.js';

test('competition tables show points, rule counts and Delete under the right headings', async ({ page }, info) => {
    const email = throwawayEmail('comps-tables');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Table Tester');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    const [user] = await findDocs('users', 'email', email);
    const compId = `tables-${user._id}`;
    await writeDocFields(`comp_rounds/${compId}`, { compId, uid: user._id, playerName: 'Table Tester', score: 90,
        holesPlayed: 18, totalPoints: 29, ruleCounts: { Birdies: 3 }, date: new Date(), createdAt: new Date() });
    await writeDocFields(`competitions/${compId}`, { name: 'Table Cup', visibility: 'public', ownerId: user._id,
        invitedUIDs: [], rules: [{ name: 'Birdies', pts: 2 }], startingPoints: {}, createdAt: new Date() });
    await page.locator('.tab-btn[data-target="tab-comp"]').click();
    await expect(page.locator(`#comp-select option[value="${compId}"]`)).toBeAttached();
    await page.locator('#comp-select').selectOption(compId);

    const leader = page.locator('#comp-leaderboard-tbody tr');
    await expect(leader).toHaveCount(1);
    const recent = page.locator('#comp-recent-rounds-tbody tr');
    const headings = page.locator('table', { has: page.locator('#comp-recent-rounds-tbody') }).locator('th');
    await expect.soft(headings).toHaveText(['Date', 'Player', 'Points', 'Detail', 'Action']);
    await expect.soft(page.locator('#comp-leaderboard-head th[data-sort="pts"]')).toBeVisible();
    await expect.soft(page.locator('#comp-leaderboard-head th[data-sort="Birdies"]')).toBeVisible();
    await expect.soft(leader.locator('td').nth(2)).toBeVisible();
    await expect.soft(leader.locator('td').nth(4)).toBeVisible();
    await expect.soft(recent.locator('td').nth(2)).toBeVisible();
    await expect.soft(headings.nth(2)).toBeVisible();
    await expect.soft(recent.locator('.del-comp-round')).toBeVisible();
    for (const col of [0, 2, 4]) {
        const [head, cell] = await Promise.all([page.locator('#comp-leaderboard-head th').nth(col).boundingBox(),
            leader.locator('td').nth(col).boundingBox()]);
        expect.soft(Math.abs(head.x - cell.x), `leaderboard column ${col + 1} sits under its heading`).toBeLessThan(2);
    }
    const card = await page.locator('#tab-comp section', { has: recent }).boundingBox();
    expect.soft(card.x + card.width, 'the Recent Rounds card fits the screen').toBeLessThanOrEqual(page.viewportSize().width);
    await page.locator('#tab-comp').screenshot({ path: info.outputPath('comps-tables.png') });
});
