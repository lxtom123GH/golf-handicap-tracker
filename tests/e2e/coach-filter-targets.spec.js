import { expect, test } from '@playwright/test';
import { findDocs, seedUxHarnessFixtures, UX_HARNESS_PERSONAS, UX_HARNESS_PASSWORD,
    writeDocFields } from './helpers/emulator.js';

test('coach can tap club and date filters independently and recover from no matches', async ({ page }, info) => {
    await seedUxHarnessFixtures();
    const { email } = UX_HARNESS_PERSONAS.coach;
    const [coach] = await findDocs('users', 'email', email);
    const athlete = 'filter-athlete-' + info.project.name;
    await writeDocFields('users/' + athlete, { uid: athlete, displayName: athlete,
        isApproved: true, coaches: [coach._id] });
    await writeDocFields('shots/filter-' + athlete, { uid: athlete, club: '7i', startLine: 'Straight',
        timestamp: new Date(Date.now() - 45 * 86_400_000).toISOString() });

    // Match the evidence viewports in the lane. Retain the separate SE layout floor.
    if (info.project.name === 'phone') await page.setViewportSize({ width: 390, height: 844 });
    if (info.project.name === 'desktop') await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill(UX_HARNESS_PASSWORD);
    await page.locator('#btn-login').click();
    await page.locator('#tab-btn-coach').click();
    await page.locator('.coach-roster-card').filter({ hasText: athlete }).getByRole('button', { name: 'View' }).click();
    const panel = page.locator('#coach-shot-dispersion');
    await expect(panel).toContainText('Start Line');
    const buttons = panel.getByRole('button');
    await expect(buttons).toHaveCount(9);
    await panel.locator('..').evaluate(el => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
    await page.screenshot({ path: info.outputPath('shot-filters.jpg'), type: 'jpeg', quality: 70, scale: 'css' });
    const card = panel.locator('..');
    const title = await card.getByRole('heading', { name: 'Detailed Shot Dispersion' }).boundingBox();
    const description = await card.locator('.section-desc').boundingBox();
    expect(description.y).toBeGreaterThanOrEqual(title.y + title.height);
    const undersized = await buttons.evaluateAll(nodes => nodes.filter(node => {
        const rect = node.getBoundingClientRect();
        return rect.width < 44 || rect.height < 44;
    }).map(node => node.textContent.trim()));
    expect(undersized).toEqual([]);

    const irons = panel.getByRole('button', { name: 'Irons', exact: true });
    await irons.click();
    await panel.getByRole('button', { name: '30 days' }).click();
    await expect(panel).toContainText('No detailed shots match');
    await expect(irons).toHaveAttribute('aria-pressed', 'true');
    await panel.getByRole('button', { name: '90 days' }).click();
    await expect(panel).toContainText('Start Line');
    await expect(irons).toHaveAttribute('aria-pressed', 'true');
    await expect(panel.getByRole('button', { name: '90 days' })).toHaveAttribute('aria-pressed', 'true');
});
