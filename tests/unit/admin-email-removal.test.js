import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn((_db, name) => ({ name })),
    getDocs: vi.fn(async (col) => {
        if (col?.name === 'preapproved_emails') {
            return {
                empty: false,
                forEach: (cb) => cb({ id: "o'brien@example.com", data: () => ({ email: "o'brien@example.com" }) }),
            };
        }
        return { empty: true, forEach: () => {} };
    }),
    doc: vi.fn(), setDoc: vi.fn(), deleteDoc: vi.fn(), updateDoc: vi.fn(),
    addDoc: vi.fn(), serverTimestamp: vi.fn(), query: vi.fn(), where: vi.fn(),
}));

import '../../src/admin.js';
import { doc, deleteDoc } from 'firebase/firestore';

describe('REPRO: Pre-approved email with apostrophe renders broken inline onclick JS SyntaxError', () => {
    beforeEach(() => {
        window.currentUserIsAdmin = true;
        document.body.innerHTML = `<table><tbody id="admin-users-list"></tbody><tbody id="admin-emails-list"></tbody></table>`;
    });

    it('Remove button onclick handler must be valid JavaScript for emails containing apostrophes', async () => {
        await window.refreshAdminDashboard();
        await vi.waitFor(() => expect(document.querySelector('#admin-emails-list button')).toBeTruthy());
        const btn = document.querySelector('#admin-emails-list button');
        expect(btn).not.toBeNull();
        expect(btn.getAttribute('onclick')).toBeNull();
        btn.click();
        expect(doc).toHaveBeenCalledWith({}, 'preapproved_emails', "o'brien@example.com");
        expect(deleteDoc).toHaveBeenCalledTimes(1);
    });
});
