import { test, expect } from '@playwright/test';
import { startWithPastRound } from './helpers/card-notices.js';

test.use({ hasTouch: true, serviceWorkers: 'block', viewport: { width: 375, height: 667 } });

test('a refusal stays reachable on Home after finishing with Fast card on', async ({ page, context }, info) => {
    page.on('dialog', dialog => dialog.accept());
    await startWithPastRound(page, { refused: true, fast: true });
    const plus = page.locator('#oc-group-scores .btn-grid-plus');
    for (let i = 0; i < 5; i++) await plus.first().click();
    for (let i = 0; i < 6; i++) await plus.last().click();
    await context.setOffline(false);
    await expect(page.getByRole('button', { name: '1 past round not saved' })).toBeVisible({ timeout: 30000 });
    await page.locator('#btn-oc-more').click();
    await page.locator('#btn-oc-finish').click();
    await page.locator('#btn-oc-save-whs').click();
    await expect(page.locator('#locker-room-msg')).toHaveText('Draft kept on this phone', { timeout: 30000 });
    await expect(page.locator('#locker-room-note')).toHaveText(
        'Draft on this phone only, excluded from scoring and competition: Robin Golfer, Kit Guest. Reopen from On Course.');
    await page.locator('#btn-post-home').click();
    await expect(page.getByRole('button', { name: 'Reopen draft' })).toHaveCount(2);
    await expect(page.locator('body')).not.toHaveClass(/round-active/);
    await expect(page.locator('#btn-oc-setup-fast-card')).toHaveAttribute('aria-pressed', 'true');
    const warning = page.locator('#oc-past-round-entry strong');
    await expect(warning).toContainText(/Not saved.*250.*Keperra/);
    await expect(warning).toBeVisible();
    await warning.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath('home.png'), scale: 'css' });
    await page.locator('#btn-oc-log-past-round').tap();
    await expect(page.locator('#add-round-form [role=status]').filter({ hasText: /Not saved.*250/ })).toBeInViewport();
});
