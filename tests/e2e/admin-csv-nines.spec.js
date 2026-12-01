import { expect, test } from '@playwright/test';
import { findDocs, seedUxHarnessFixtures, UX_HARNESS_PASSWORD, UX_HARNESS_PERSONAS } from './helpers/emulator.js';

test('Admin imports a nine-hole Stableford score for the selected golfer', async ({ page }) => {
    await seedUxHarnessFixtures();
    const [golfer] = await findDocs('users', 'email', UX_HARNESS_PERSONAS.player.email);
    await page.goto('/');
    await page.locator('#auth-email').fill(UX_HARNESS_PERSONAS.admin.email);
    await page.locator('#auth-password').fill(UX_HARNESS_PASSWORD);
    await page.locator('#btn-login').click();
    await page.locator('#tab-btn-admin').click();
    await page.locator('#import-player-select').selectOption(golfer._id);
    const course = `Synthetic Links ${Date.now()}`;
    const csv = `date,course,holes,courseRating,slopeRating,par,stablefordPoints,dailyHandicap\n2026-01-18,${course},9,35,113,35,18,7`;
    await page.locator('#csv-file-input').setInputFiles({ name: 'nine.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await page.locator('#btn-import-csv').click();
    await expect(page.locator('#import-msg')).toContainText('1 rounds added');
    const rounds = await findDocs('whs_rounds', 'course', course);
    expect(rounds).toHaveLength(1);
    expect(rounds[0]).toMatchObject({ uid: golfer._id, holesPlayed: 9, adjustedGross: 42 });
});
