// ==========================================================================
// whs-offline-readback.spec.js — the evidence lane for "the app said saved"
// ==========================================================================
//
// Uses the REAL app build on localhost with the REAL Firebase SDK config
// (src/firebase-config.js boots persistentLocalCache over IndexedDB here, the
// one place in this repo where the durable offline write queue actually
// exists — the node offline suite cannot simulate it and says so).
//
// Close the writing page offline, reopen on the same browser storage to
// sync, then verify the result through an independent, empty browser context.
// A separate case demonstrates the misleading toast on rules rejection.

import { DENY_EXTERNAL_PROXY } from './helpers/e2e-safety.js';
import { test, expect } from '@playwright/test';
import {
    seedPreapprovedEmail,
    throwawayEmail,
    findDocs,
    registerAndVerifySignup,
} from './helpers/emulator.js';

const PASSWORD = 'e2e-password-1';

async function registerFreshUser(page) {
    const email = throwawayEmail('offline-rb');
    await seedPreapprovedEmail(email);
    await page.goto('/');
    await page.locator('#btn-register').click();
    await page.locator('#auth-name').fill('Offline Readback');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill(PASSWORD);
    await registerAndVerifySignup(page, email);
    return email;
}

async function openRoundForm(page, score) {
    await page.locator('#btn-oc-log-past-round').click();
    await page.locator('#course-select').selectOption({ value: 'Keperra - Old (1-18)|Yellow (Men)' });
    await page.locator('input[name="entry-mode"][value="manual-ags"]').check();
    await page.locator('#score').fill(score);
    // The Date Played field is required; per-round fill (the form reset is
    // known to clear it without re-defaulting).
    const today = new Date();
    const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    await page.locator('#date').fill(ymd);
    return ymd;
}

test('(a) offline save says saved; a fresh session reads back exactly ONE correct round', async ({ page, browser, context, baseURL }) => {
    const email = await registerFreshUser(page);
    const [user] = await findDocs('users', 'email', email);
    expect(user).toBeTruthy();

    const ymd = await openRoundForm(page, '88');

    const dialogs = [];
    page.on('dialog', d => { dialogs.push(d.message()); d.dismiss(); });

    await page.context().setOffline(true);
    await page.locator('#add-round-form button[type="submit"]').click();

    // The UI says saved, twice: the offline-specific alert and the toast.
    await expect(page.locator('#round-save-toast')).toBeVisible();
    await expect(page.locator('#round-save-toast')).toHaveText('Round saved to your WHS record.');
    expect(dialogs.some(m => m.includes("don't enter it again")), JSON.stringify(dialogs)).toBe(true);
    await expect(page.locator('#add-round-container')).toBeHidden();

    // The server has NOTHING yet — "saved" is the durable queue talking.
    expect(await findDocs('whs_rounds', 'uid', user._id)).toHaveLength(0);

    // The toast fires when the write is issued, before IndexedDB has stored it.
    // The history row comes from the Firestore listener, which only sees the
    // round once the local commit is done; closing earlier can lose the write.
    await expect(page.locator('#history-tbody tr td strong')).toHaveText('88');

    // Close BEFORE reconnect so the original page cannot flush the write.
    await page.close();
    await context.setOffline(false);
    const reopened = await context.newPage();
    await reopened.goto('/');
    await expect(reopened.locator('#main-app')).toBeVisible();

    // Exactly ONE round, with the right fields (polled: the sync is async).
    let rounds = [];
    await expect.poll(async () => {
        rounds = await findDocs('whs_rounds', 'uid', user._id);
        return rounds.length;
    }, { timeout: 30_000, message: 'the offline-saved round must land exactly once after reconnect' }).toBe(1);
    const round = rounds[0];
    expect(round.adjustedGross).toBe(88);
    // The app derives the saved course string from the select's option value
    // (`${cName} - ${tName}`): "Keperra - Old (1-18)|Yellow (Men)" saves as:
    expect(round.course).toBe('Keperra - Old (1-18) - Yellow (Men)');
    expect(round.uid).toBe(user._id);
    // The app stamps date from the Date Played box (local midnight), not the
    // moment of entry.
    const [y, m, d] = ymd.split('-').map(Number);
    expect(new Date(round.date).getTime()).toBe(new Date(y, m - 1, d).getTime());

    // Fresh sign-in with no shared IndexedDB, cookies or local storage.
    const reader = await browser.newContext({ baseURL, proxy: DENY_EXTERNAL_PROXY });
    try {
        const fresh = await reader.newPage();
        await fresh.goto('/');
        await fresh.locator('#auth-email').fill(email);
        await fresh.locator('#auth-password').fill(PASSWORD);
        await fresh.locator('#btn-login').click();
        await fresh.locator('.tab-btn[data-target="tab-whs"]').click();
        const rows = fresh.locator('#history-tbody tr');
        await expect(rows).toHaveCount(1, { timeout: 15_000 });
        await expect(rows).toContainText(round.course);
        await expect(rows.locator('td strong')).toHaveText('88');
        // Recheck after sign-in so a late duplicate cannot pass the first poll.
        expect(await findDocs('whs_rounds', 'uid', user._id)).toHaveLength(1);
    } finally {
        await reader.close();
    }
});

test('(c) a write the rules reject still says saved — and never lands anywhere', async ({ page }) => {
    const email = await registerFreshUser(page);
    const [user] = await findDocs('users', 'email', email);

    await openRoundForm(page, '250');
    // This form's box caps the score input at max=200 (a typo guard), so the
    // UI itself would refuse 250 HERE. The rules are the second net for the
    // write paths that have no such box (on-course save, admin CSV import).
    // Drop the box guard so the app's real save path issues the write.
    await page.locator('#score').evaluate(el => el.removeAttribute('max'));
    await page.locator('#score').fill('250');

    const consoleErrors = [];
    page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });

    await page.locator('#add-round-form button[type="submit"]').click();

    // The UI says saved. Unconditionally: addRound returns true the moment
    // the fire-and-forget write is handed over; it never walks it back.
    await expect(page.locator('#round-save-toast')).toHaveText('Round saved to your WHS record.');
    await expect(page.locator('#add-round-container')).toBeHidden();

    // The rejection surfaces ONLY as a console error ("Cloud Save Fail
    // (addRound)") — no toast, no alert, no badge.
    await expect.poll(
        () => consoleErrors.some(t => t.includes('Cloud Save Fail (addRound)')),
        { timeout: 20_000, message: 'the rules rejection must show up as the fire-and-forget console.error' },
    ).toBe(true);

    // The server never stores the round.
    expect(await findDocs('whs_rounds', 'uid', user._id)).toHaveLength(0);
});
