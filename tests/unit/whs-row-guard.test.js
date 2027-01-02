import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { deleteDoc, onSnapshot, updateDoc } from 'firebase/firestore';
import { AppState } from '../../src/state.js';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('../../src/auth-v2.js', () => ({ setupAuthUI: vi.fn() }));
vi.mock('../../src/notifications.js', () => ({ initNotifications: vi.fn() }));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn(), where: vi.fn(), orderBy: vi.fn(), query: vi.fn(), onSnapshot: vi.fn(),
    doc: (_, ...path) => path.join('/'),
    getDoc: async () => ({ exists: () => false }),
    deleteDoc: vi.fn(), updateDoc: vi.fn()
}));

beforeAll(async () => {
    document.body.innerHTML = `
        <select id="player-select"><option>A</option><option>B</option></select>
        <span id="record-player-name"></span><div id="readonly-warning-container"></div>
        <div id="add-round-container"></div><table><tbody id="history-tbody"></tbody></table>`;
    const { bindWHSForm } = await import('../../src/app-v4.js');
    bindWHSForm();
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
});

function selectPlayer(uid) {
    const select = document.getElementById('player-select');
    select.value = uid;
    select.dispatchEvent(new Event('change'));
}

async function loadRow(uid, action) {
    const deliver = onSnapshot.mock.lastCall[2];
    await deliver({
        metadata: { fromCache: true, hasPendingWrites: false },
        forEach: visit => visit({ id: uid + '1', data: () => ({
            uid, course: 'Test', rating: 72, slope: 113, adjustedGross: 85,
            date: new Date(2025, 5, 1), holesPlayed: 18, notCounting: action === 'Include'
        }) })
    });
    const menu = document.querySelector('#history-tbody details');
    menu.open = true;
    const button = menu.querySelector(action === 'Delete' ? '.del-round-btn' : '.toggle-count-btn');
    expect(button.textContent.trim()).toBe(action);
    return button;
}

describe.each(['admin', 'coach'])('%s switching players', role => {
    it.each([
        ['Delete', 'before click'], ['Exclude', 'before click'], ['Include', 'before click'],
        ['Delete', 'during confirmation'], ['Exclude', 'during confirmation']
    ])('blocks %s after a switch %s', async (action, timing) => {
        // Coaches can edit their own rows before switching to a student.
        AppState.currentUser = role === 'admin' ? { uid: 'admin' } : { uid: 'A', isCoach: true };
        vi.stubGlobal('currentUserIsAdmin', role === 'admin');
        vi.stubGlobal('confirm', vi.fn(() => true));
        selectPlayer('A');
        const button = await loadRow('A', action);
        if (timing === 'before click') selectPlayer('B');
        else confirm.mockImplementationOnce(() => {
            selectPlayer('B');
            return true;
        });

        button.click();
        expect(AppState.viewingPlayerId).toBe('B');
        expect(button.isConnected).toBe(true);
        expect(deleteDoc).not.toHaveBeenCalled();
        expect(updateDoc).not.toHaveBeenCalled();
        if (action === 'Include') expect(confirm).not.toHaveBeenCalled();

        // The same action still works on a current, editable row.
        const uid = role === 'admin' ? 'B' : 'A';
        if (role === 'coach') selectPlayer(uid);
        confirm.mockClear();
        const current = await loadRow(uid, action);
        current.click();
        expect(confirm).toHaveBeenCalledTimes(action === 'Include' ? 0 : 1);
        const path = `whs_rounds/${uid}1`;
        if (action === 'Delete') expect(deleteDoc).toHaveBeenCalledExactlyOnceWith(path);
        else expect(updateDoc).toHaveBeenCalledExactlyOnceWith(path, { notCounting: action === 'Exclude' });
    });
});
