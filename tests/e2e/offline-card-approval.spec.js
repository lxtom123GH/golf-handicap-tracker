import { test, expect } from '@playwright/test';
import {
    seedPreapprovedEmail, throwawayEmail, findDocs, registerAndVerifySignup, readDoc, writeDocFields,
} from './helpers/emulator.js';

test('closing the page offline preserves both halves of a card approval', async ({ page, context }) => {
    const email = throwawayEmail('offline-card');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Card Fixture');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('e2e-password-1');
    await registerAndVerifySignup(page, email);
    const [user] = await findDocs('users', 'email', email);
    const uid = user._id;
    const proposal = 'pending_rounds/' + uid;
    const round = 'whs_rounds/offline-card_' + uid;
    await writeDocFields(proposal, {
        uid, playerUid: uid, markerUid: 'synthetic-marker', markerName: 'Marker',
        status: 'pending', proposedAt: new Date(), roundId: 'offline-card',
        course: 'Fixture Course', rating: 72, slope: 113, adjustedGross: 82,
        holesPlayed: 18, date: new Date(),
    });
    await page.reload();
    await page.locator('.tab-btn[data-target="tab-whs"]').click();
    const approve = page.locator('#pending-cards-list').getByRole('button', { name: 'Approve' });
    await expect(approve).toBeVisible();
    await context.setOffline(true);
    await approve.click();
    await expect(page.locator('#history-tbody')).toContainText('Fixture Course', { timeout: 25000 });
    expect(await readDoc(round)).toBeNull();
    await page.close();
    await context.setOffline(false);
    const reopened = await context.newPage();
    await reopened.goto('/');
    await expect.poll(async () => (await readDoc(round))?.adjustedGross).toBe(82);
    await expect.poll(async () => (await readDoc(proposal))?.status).toBe('approved');
});
