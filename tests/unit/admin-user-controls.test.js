import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ users: [], updateDoc: vi.fn(), deleteDoc: vi.fn() }));
vi.mock('../../src/firebase-config.js', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
    collection: (_db, name) => name,
    doc: (_db, collection, id) => ({ collection, id }),
    getDocs: async collection => ({ forEach: fn => {
        if (collection === 'users') mocks.users.forEach(u => fn({ id: u.id, data: () => u.data }));
        if (collection === 'preapproved_emails') fn({ id: "o'brien@example.test" });
    } }),
    updateDoc: (...args) => mocks.updateDoc(...args),
    setDoc: vi.fn(), deleteDoc: mocks.deleteDoc, addDoc: vi.fn(), serverTimestamp: vi.fn(),
}));
await import('../../src/admin.js');

beforeEach(() => {
    document.body.innerHTML = '<table><tbody id="admin-users-list"></tbody></table>';
    window.currentUserIsAdmin = true;
    mocks.updateDoc.mockReset();
    mocks.users = [{ id: 'test-pending', data: {
        displayName: 'Test Pending C', email: 'test-pending@example.invalid',
        isApproved: false, isCoach: true, videoQuotaBytes: 700 * 1024 * 1024,
    } }];
});

describe('admin user control labels and existing handlers', () => {
    it.each(['Approved', 'Coach', 'Video quota (MB)'])('includes visible caption "%s" in the accessible name', async caption => {
        await window.refreshAdminDashboard();
        const label = [...document.querySelectorAll('#admin-users-list label')]
            .find(el => el.querySelector('.admin-user-field')?.textContent === caption);
        expect(label).toBeDefined();
        expect(label.querySelector('input').getAttribute('aria-label')).toContain(caption);
    });

    it('names every input for its user and keeps visible approval/coach labels', async () => {
        await window.refreshAdminDashboard();
        const inputs = [...document.querySelectorAll('#admin-users-list input')];
        expect(inputs).toHaveLength(3);
        expect(inputs.map(el => el.getAttribute('aria-label'))).toEqual([
            'Approved Test Pending C (test-pending@example.invalid)',
            'Coach Test Pending C (test-pending@example.invalid)',
            'Video quota (MB) for Test Pending C (test-pending@example.invalid)',
        ]);
        expect(inputs[0].closest('label').textContent).toContain('Approved');
        expect(inputs[1].closest('label').textContent).toContain('Coach');
        expect(inputs[0].checked).toBe(false);
        expect(inputs[1].checked).toBe(true);
        expect(inputs[2].value).toBe('700');
        expect(inputs.every(el => !el.hasAttribute('onchange'))).toBe(true);
        inputs[0].checked = true;
        inputs[1].checked = false;
        inputs[2].value = '600';
        inputs.forEach(input => input.dispatchEvent(new Event('change')));
        const ref = { collection: 'users', id: 'test-pending' };
        expect(mocks.updateDoc.mock.calls).toEqual([
            [ref, { isApproved: true }],
            [ref, { isCoach: false }],
            [ref, { videoQuotaBytes: 600 * 1024 * 1024 }],
        ]);
    });

    it('removes an address containing a quote without an inline handler', async () => {
        document.body.innerHTML += '<table><tbody id="admin-emails-list"></tbody></table>';
        await window.refreshAdminDashboard();
        const button = document.querySelector('#admin-emails-list button');
        expect(button.hasAttribute('onclick')).toBe(false);
        button.click();
        expect(mocks.deleteDoc).toHaveBeenCalledWith({ collection: 'preapproved_emails', id: "o'brien@example.test" });
    });

    it('escapes names in text and attribute contexts', async () => {
        const name = '<img src=x onerror="bad()"> & "Tester"';
        mocks.users[0].data.displayName = name;
        await window.refreshAdminDashboard();
        expect(document.querySelector('img')).toBeNull();
        expect(document.querySelector('.admin-user-name').textContent).toBe(name);
        expect(document.querySelector('input').getAttribute('aria-label'))
            .toBe(`Approved ${name} (test-pending@example.invalid)`);
    });

    it('preserves the admin-only write guard and exact approval update', async () => {
        window.currentUserIsAdmin = false;
        await window.toggleUserApproval('test-pending', true);
        expect(mocks.updateDoc).not.toHaveBeenCalled();
        window.currentUserIsAdmin = true;
        await window.toggleUserApproval('test-pending', true);
        expect(mocks.updateDoc).toHaveBeenCalledWith(
            { collection: 'users', id: 'test-pending' }, { isApproved: true });
    });
});
