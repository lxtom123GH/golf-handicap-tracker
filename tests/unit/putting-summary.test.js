import { expect, it, vi } from 'vitest';
import { getDocs } from 'firebase/firestore';
import { runStatAnalysis } from '../../src/oncourse.js';
import { AppState } from '../../src/state.js';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: { currentUser: { uid: 'me' } }, functions: {} }));
vi.mock('../../src/ui.js', () => ({ UI: {} }));
vi.mock('firebase/functions', () => ({ httpsCallable: () => async () => ({ data: { answer: 'ok' } }) }));
vi.mock('firebase/firestore', async orig => ({
    ...(await orig()),
    collection: vi.fn(), query: vi.fn(), where: vi.fn(), getDocs: vi.fn(),
}));

it('shows the number of putts behind each percentage in Instant Analysis', async () => {
    document.body.innerHTML = '<div id="stat-analysis-results"></div>';
    AppState.liveRoundGroups = [{ uid: 'me', scores: { 1: 4 } }];
    const putts = [{ puttLine: 'Off Line' }, ...Array(5).fill({ puttRead: 'Good Read' })];
    getDocs.mockResolvedValueOnce(putts.map(tags => ({
        data: () => ({ uid: 'me', club: 'Putter', ...tags }),
    })));

    await runStatAnalysis();

    const summary = document.querySelector('#stat-analysis-results').textContent;
    expect(summary).toContain('0 of 1 started on line (0%) · 5 of 5 good reads (100%)');
});
