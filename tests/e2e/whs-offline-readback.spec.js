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
// Hold a second write online, then let the real rules reject it.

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

// Record transient claims too. A toast can expire before History updates,
// and a later refusal must not excuse an earlier promise of success.
async function submitWhileBlocked(page, uid, score) {
    const dialogs = [];
    page.on('dialog', d => { dialogs.push(d.message()); return d.dismiss(); });
    const waiting = 'Card 1. Not confirmed yet. Leave this page open and keep your scorecard. Starting a different round clears this form.';
    const messages = await page.evaluateHandle(waiting => {
        const modal = document.querySelector('#add-round-container');
        const toast = document.querySelector('#round-save-toast');
        const lines = () => modal.innerText.split('\n').map(line => line.trim()).filter(Boolean);
        // Check every new line, including euphemisms for success. Only these
        // three additions are expected between tapping Save and the answer.
        // innerText can concatenate the two adjacent inline buttons.
        const buttons = ['Log a different round', 'Waiting for confirmation…'];
        const allowed = new Set([...lines(), waiting, ...buttons, buttons.join('')]);
        const unexpected = new Set();
        const check = () => {
            if (!toast.classList.contains('hidden')) unexpected.add(toast.textContent);
            if (modal.classList.contains('hidden')) return unexpected.add('form closed');
            for (const line of lines()) {
                if (!allowed.has(line) || /\bsaved\b|will sync/i.test(line)) unexpected.add(line);
            }
        };
        const watch = new MutationObserver(check);
        for (const el of [modal, toast]) {
            watch.observe(el, { subtree: true, attributes: true, characterData: true, childList: true });
        }
        check();
        return unexpected;
    }, waiting);

    const checkClaims = async () => {
        expect([...dialogs, ...await messages.evaluate(seen => [...seen])],
            'no success message or promise of delivery before confirmation').toEqual([]);
    };
    const submit = page.locator('#add-round-form button[type="submit"]');
    await submit.click();
    // History witnesses the local commit only. Closing earlier can lose the write.
    await expect(page.locator('#history-tbody tr td strong')).toHaveText(score);
    expect(await findDocs('whs_rounds', 'uid', uid)).toHaveLength(0);
    await checkClaims();
    await expect(submit).toBeVisible();
    await expect(submit).toBeDisabled();
    await expect(submit).toHaveText('Waiting for confirmation…');
    await expect(page.locator('#add-round-form [role=status]:visible').filter({ hasText: 'Not confirmed yet' }))
        .toHaveText(waiting);
    await expect(page.locator('#round-save-toast')).toBeHidden();
    await checkClaims();
    return checkClaims;
}

test('(a) offline entry waits for confirmation; a fresh session reads back exactly ONE correct round', async ({ page, browser, context, baseURL }) => {
    const email = await registerFreshUser(page);
    const [user] = await findDocs('users', 'email', email);
    expect(user).toBeTruthy();

    const ymd = await openRoundForm(page, '88');

    await context.setOffline(true);
    await submitWhileBlocked(page, user._id, '88');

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
    }, { timeout: 30_000, message: 'the offline round must land exactly once after reconnect' }).toBe(1);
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

test.describe('online with the Write channel held', () => {
    // WebKit can bypass page.route under service worker control. Leave (a)
    // on its normal service worker and use the real SDK in both cases.
    test.use({ serviceWorkers: 'block' });
    test('(c) a refused write never claims success and never lands', refusedWrite);
});

async function refusedWrite({ page }) {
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

    // Hold the write online so even a fast emulator cannot race the assertions.
    const gate = Promise.withResolvers();
    let held = false;
    await page.route('**/*Firestore/Write/**', async route => {
        held = true;
        await gate.promise;
        await route.continue();
    });
    try {
        const checkClaims = await submitWhileBlocked(page, user._id, '250');
        await expect.poll(() => held, { message: 'a Firestore write is waiting at the gate' }).toBe(true);
        await checkClaims();
    } finally {
        gate.resolve();
    }

    await expect.poll(
        () => consoleErrors.some(t => t.includes('Cloud Save Fail (addRound)')),
        { timeout: 20_000, message: 'the rules rejection must show up in the console' },
    ).toBe(true);

    await expect(page.locator('#add-round-form [role=status]:visible').filter({ hasText: /not saved/i }))
        .toContainText(/250.*Keperra/);
    await expect(page.locator('#score')).toBeEditable();
    await expect(page.locator('#round-save-toast')).toBeHidden();

    // The server never stores the round.
    expect(await findDocs('whs_rounds', 'uid', user._id)).toHaveLength(0);
}
