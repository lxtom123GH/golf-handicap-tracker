import { expect, test } from '@playwright/test';
import { findDocs, seedUxHarnessFixtures, UX_HARNESS_PASSWORD, UX_HARNESS_PERSONAS } from './helpers/emulator.js';

test('a double tap imports one excluded round with its quoted course and original score', async ({ page }) => {
    await seedUxHarnessFixtures();
    const [golfer] = await findDocs('users', 'email', UX_HARNESS_PERSONAS.player.email);
    await page.goto('/');
    await page.locator('#auth-email').fill(UX_HARNESS_PERSONAS.admin.email);
    await page.locator('#auth-password').fill(UX_HARNESS_PASSWORD);
    await page.locator('#btn-login').click();
    await page.locator('#tab-btn-admin').click();
    await page.locator('#import-player-select').selectOption(golfer._id);

    const course = `East "Old", Links ${Date.now()}`;
    const csv = 'date,course,holes,adjustedGross,courseRating,slopeRating,isCounting\r\n' +
        `2026-01-18,"${course.replaceAll('"', '""')}",18,83,72,113,false\r\n`;
    await page.locator('#csv-file-input').setInputFiles({ name: 'round.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    // Both taps happen before the real File.text() promise can resolve.
    await page.locator('#btn-import-csv').evaluate(button => { button.click(); button.click(); });
    await expect(page.locator('#import-msg')).toContainText('1 rounds added');
    const rounds = await findDocs('whs_rounds', 'course', course);
    expect(rounds).toHaveLength(1);
    expect(rounds[0]).toMatchObject({ uid: golfer._id, course, holes: 18, adjustedGross: 83, rating: 72, slope: 113, notCounting: true });
});
