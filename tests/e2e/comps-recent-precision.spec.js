import { test, expect } from '@playwright/test';
import { seedPreapprovedEmail, throwawayEmail, registerAndVerifySignup,
    findDocs, writeDocFields } from './helpers/emulator.js';

test('Recent Rounds shows points at the same precision as the leaderboard', async ({ page }, info) => {
    const email = throwawayEmail('comps-precision');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Precision Tester');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    const [user] = await findDocs('users', 'email', email);
    const compId = `precision-${user._id}`;
    // Newest first in Recent Rounds; the leaderboard sorts the same rows by points.
    const rounds = [['Ann', 29, '29'], ['Bob', 0.6000000000000001, '0.6'], ['Cat', 0.123456, '0.123456'], ['Dan', -1.2000000000000002, '-1.2']];
    for (const [i, [playerName, totalPoints]] of rounds.entries()) {
        await writeDocFields(`comp_rounds/${compId}-${i}`, { compId, uid: `${user._id}-${i}`, playerName, score: 90,
            holesPlayed: 18, totalPoints, ruleCounts: { Pars: 6 }, date: new Date(Date.now() - i * 86400000), createdAt: new Date() });
    }
    await writeDocFields(`competitions/${compId}`, { name: 'Precision Cup', visibility: 'public', ownerId: user._id,
        invitedUIDs: [], rules: [{ name: 'Pars', pts: 0.1 }], startingPoints: {}, createdAt: new Date() });
    await page.locator('.tab-btn[data-target="tab-comp"]').click();
    await expect(page.locator(`#comp-select option[value="${compId}"]`)).toBeAttached();
    await page.locator('#comp-select').selectOption(compId);

    const shown = rounds.map(r => r[2]);
    await expect(page.locator('#comp-leaderboard-tbody tr td:nth-child(3)')).toHaveText(shown);
    const recent = page.locator('#comp-recent-rounds-tbody tr');
    await recent.first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath('recent.png') });
    await expect(recent.locator('td:nth-child(2)')).toHaveText(rounds.map(r => r[0]));
    await expect(recent.locator('td:nth-child(3)')).toHaveText(shown);
    // Display only: the saved round keeps every digit.
    const saved = await findDocs('comp_rounds', 'compId', compId);
    expect(saved.map(r => r.totalPoints).sort()).toEqual(rounds.map(r => r[1]).sort());
});
