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

describe('REPRO: Pre-approved email with apostrophe renders broken inline onclick JS SyntaxError', () => {
    beforeEach(() => {
        window.currentUserIsAdmin = true;
        document.body.innerHTML = `<table><tbody id="admin-users-list"></tbody><tbody id="admin-emails-list"></tbody></table>`;
    });

    it('Remove button onclick handler must be valid JavaScript for emails containing apostrophes', async () => {
        await window.refreshAdminDashboard();
        await new Promise(r => setTimeout(r, 20));
        const btn = document.querySelector('#admin-emails-list button');
        expect(btn).not.toBeNull();
        const remove = vi.spyOn(window, 'removePreapprovedEmail').mockResolvedValue();
        const onclickAttr = btn.getAttribute('onclick');
        // Compiling the browser-decoded onclick attribute must not throw SyntaxError!
        expect(() => new Function(onclickAttr)).not.toThrow();
        btn.click();
        expect(remove).toHaveBeenCalledWith("o'brien@example.com");
    });
});
