import { it, expect, vi } from 'vitest';
import { bindAdminInvite } from '../../src/admin.js';
import { addDoc } from 'firebase/firestore';
vi.mock('../../src/firebase-config.js', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
    collection: (_db, name) => name, serverTimestamp: () => 'now', addDoc: vi.fn(async () => ({})),
    getDocs: async () => ({ forEach: cb => cb({ id: 'synthetic', data: () => ({ isApproved: true }) }) }),
}));

it('skips whole malformed rows while preserving valid decimal ratings on neighbouring cards', async () => {
    document.body.innerHTML = '<select id="import-player-select"></select><input id="csv-file-input" type="file">'
        + '<button id="btn-import-csv"></button><p id="import-msg"></p>';
    window.currentUserIsAdmin = true;
    const numbers = [
        '18,70,72.3,113,,,',
        '18,7O,72,113,36,0,72', '18,80,72x,113,,,', '18,80,72,113x,,,',
        '18x,80,72,113,,,', '18,,72,113,3O,0,72', '18,,72,113,30,4x,72',
        '18,,72,113,30,4,72x', '18,Infinity,72,113,,,',
        '18,81,71.5,119,,,',
    ];
    const csv = ['date,course,holes,adjustedGross,courseRating,slopeRating,stablefordPoints,dailyHandicap,par',
        ...numbers.map(n => '2026-09-01,Test Course,' + n)].join('\n');
    Object.defineProperty(document.querySelector('input'), 'files', { value: [{ text: async () => csv }] });
    bindAdminInvite();
    await Promise.resolve();
    document.querySelector('button').click();
    await vi.waitFor(() => expect(document.querySelector('p').textContent).toContain('Import complete'));
    expect(addDoc.mock.calls.map(([, r]) => [r.adjustedGross, r.rating])).toEqual([[70,72.3], [81,71.5]]);
    expect(document.querySelector('p').textContent).toContain('8 rows skipped');
});
