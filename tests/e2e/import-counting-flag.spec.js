import { test, expect } from '@playwright/test';
import { findDocs, seedUxHarnessFixtures, UX_HARNESS_PASSWORD, UX_HARNESS_PERSONAS } from './helpers/emulator.js';

test('Admin imports a spreadsheet FALSE as an excluded handicap round', async ({ page }) => {
    await seedUxHarnessFixtures();
    const [player] = await findDocs('users', 'email', UX_HARNESS_PERSONAS.player.email);
    await page.goto('/');
    await page.locator('#auth-email').fill(UX_HARNESS_PERSONAS.admin.email);
    await page.locator('#auth-password').fill(UX_HARNESS_PASSWORD);
    await page.locator('#btn-login').click();
    await page.locator('#tab-btn-admin').click();
    await page.locator('#import-player-select').selectOption(player._id);

    const course = `Spreadsheet test ${Date.now()}`;
    const csv = `date,course,holes,adjustedGross,courseRating,slopeRating,isCounting\n2026-11-01,${course},18,82,72,120,FALSE`;
    await page.locator('#csv-file-input').setInputFiles({
        name: 'scores.csv', mimeType: 'text/csv', buffer: Buffer.from(csv),
    });
    await page.locator('#btn-import-csv').click();
    await expect(page.locator('#import-msg')).toContainText('1 rounds added');
    const rows = await findDocs('whs_rounds', 'course', course);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ uid: player._id, adjustedGross: 82, notCounting: true });
});
