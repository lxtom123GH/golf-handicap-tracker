import { describe, it, expect, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({
    writtenRounds: [],
}));

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn((_db, name) => ({ name })),
    addDoc: vi.fn(async (_col, docData) => {
        h.writtenRounds.push(docData);
        return { id: `csv_${h.writtenRounds.length}` };
    }),
    serverTimestamp: vi.fn(() => 'TS'),
    getDocs: vi.fn(async () => ({
        docs: [{ id: 'u1', data: () => ({ displayName: 'Alex', isApproved: true }) }],
        forEach: (cb) => cb({ id: 'u1', data: () => ({ displayName: 'Alex', isApproved: true }) }),
    })),
    query: vi.fn(), where: vi.fn(), orderBy: vi.fn(), doc: vi.fn(),
    setDoc: vi.fn(), updateDoc: vi.fn(), deleteDoc: vi.fn(),
}));

import { normalizeRoundDoc } from '../../src/state.js';
import { gaScoreRecord } from '../../src/ga-score-record.js';
import { bindAdminInvite } from '../../src/admin.js';

describe('nine-hole CSV imports', () => {
    beforeEach(() => {
        h.writtenRounds = [];
        window.currentUserIsAdmin = true;
        document.body.innerHTML = `
            <select id="import-player-select"><option value="u1" selected>Alex</option></select>
            <input type="file" id="csv-file-input" />
            <button id="btn-import-csv">Import</button>
            <div id="import-msg"></div>
        `;
    });

    it('importing 9-hole CSV rows must persist holesPlayed=9 and use 2*holes (18) Stableford baseline', async () => {
        const csv = [
            'date,course,courseRating,slopeRating,holes,par,dailyHandicap,stablefordPoints,adjustedGross,isCounting',
            '2026-10-01,Keperra Old 9,35,126,9,36,8,18,,true',
            '2026-10-02,Keperra Old 9,35,126,9,36,8,,42,true',
        ].join('\n');

        const fileInput = document.getElementById('csv-file-input');
        Object.defineProperty(fileInput, 'files', {
            value: [{ text: async () => csv }],
        });

        bindAdminInvite();
        await Promise.resolve();
        document.getElementById('btn-import-csv').click();
        await vi.waitFor(() => expect(h.writtenRounds).toHaveLength(2));
        expect.soft(h.writtenRounds[0]).toHaveProperty('holesPlayed', 9);
        const [r1, r2] = h.writtenRounds.map((r, i) => normalizeRoundDoc({ id: `r${i + 1}`, ...r }));

        // Bug 1: holesPlayed must be 9 so gaScoreRecord pairs the two nines into ONE 18-hole differential
        expect.soft(r1.holesPlayed).toBe(9);
        expect.soft(r2.holesPlayed).toBe(9);
        expect.soft(gaScoreRecord([r2, r1]).completed).toHaveLength(1);

        // Bug 2: 18 Stableford pts over 9 holes (par 36, DH 8) = AGS 36 + 8 - (18 - 18) = 44, NOT 62!
        expect(r1.adjustedGross).toBe(44);
    });
});
