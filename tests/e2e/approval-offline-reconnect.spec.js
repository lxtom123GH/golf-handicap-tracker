import { test, expect } from '@playwright/test';
import { findDocs, readDoc, registerAndVerifySignup, seedPreapprovedEmail, writeDocFields } from './helpers/emulator.js';

test('queued card approval reconnects after closing the tab', async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'One persistent-cache browser is enough for this regression');
    const email = `card-approval-${Date.now()}@example.invalid`;
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Synthetic Player');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('synthetic-pass-1');
    await registerAndVerifySignup(page, email);
    const [player] = await findDocs('users', 'email', email);
    const proposalId = `offline-${player._id}`;
    const proposal = `pending_rounds/${proposalId}`;
    const round = `whs_rounds/attested_${player._id}_${proposalId}`;
    await writeDocFields(proposal, {
        playerUid: player._id, markerUid: 'synthetic-marker', markerName: 'Synthetic Marker',
        status: 'pending', course: 'Synthetic Course', adjustedGross: 84, holesPlayed: 18,
        date: '2026-01-15T00:00:00.000Z',
    });
    // Cards are fetched once at startup, which may be before the seed above.
    await page.reload();
    await expect(page.locator('#main-app')).toBeVisible();
    await page.locator('.tab-btn[data-target="tab-whs"]').click();
    const approve = page.locator('#pending-cards-list').getByRole('button', { name: 'Approve' });
    await expect(approve).toBeVisible();
    await context.setOffline(true);
    try {
        await approve.click();
        await expect(page.getByRole('button', { name: 'Waiting to sync…' })).toBeDisabled();
        expect((await readDoc(proposal)).status).toBe('pending');
        expect(await readDoc(round)).toBeNull();
        // The button changes before IndexedDB has stored the batch. The history
        // row only appears once the local commit is done; closing earlier can
        // lose the approval.
        await expect(page.locator('#history-tbody tr td strong')).toHaveText('84');
        await page.close();
    } finally {
        await context.setOffline(false);
    }
    const reopened = await context.newPage();
    await reopened.goto('/');
    await expect.poll(async () => [(await readDoc(proposal)).status, (await readDoc(round))?.uid],
        { timeout: 25_000 }).toEqual(['approved', player._id]);
    expect((await readDoc(round)).adjustedGross).toBe(84);
});
