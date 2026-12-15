/**
 * BL-4.17 stored-XSS sweep — every renderer that interpolates Firestore,
 * AI-output or storage-derived values into innerHTML must escape or coerce
 * them first. Payloads here mimic what a signed-in attacker can store in
 * their own round/competition/shot documents, which coaches, competition
 * organisers and admins then render.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

const { getDocs, query, collection } = vi.hoisted(() => ({
    getDocs: vi.fn(),
    query: vi.fn((...args) => args),
    collection: vi.fn((db, name) => name),
}));
vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection, query, where: vi.fn(), orderBy: vi.fn(), onSnapshot: vi.fn(),
    addDoc: vi.fn(), serverTimestamp: vi.fn(), setDoc: vi.fn(), doc: vi.fn(),
    updateDoc: vi.fn(), getDoc: vi.fn(), getDocs, writeBatch: vi.fn(),
    deleteDoc: vi.fn(), arrayUnion: vi.fn(), arrayRemove: vi.fn(), or: vi.fn(),
    increment: vi.fn(), limit: vi.fn(),
}));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('../../src/notifications.js', () => ({ initNotifications: vi.fn() }));
vi.mock('../../src/videos.js', () => ({ renderVideoLibrary: vi.fn() }));
vi.mock('../../src/modules/hole-plan-card.js', () => ({ mountHolePlanCard: vi.fn() }));
vi.mock('../../src/modules/intent-render.js', () => ({ renderIntentPanel: vi.fn() }));
vi.mock('../../src/analytics.js', () => ({ aggregateShotPatterns: vi.fn() }));

const PWN = 'window.__pwned=1';
const IMG = `<img src=x onerror="${PWN}">`;
const ATTR = `"><svg onload="${PWN}">`;

beforeEach(() => {
    delete window.__pwned;
    document.body.innerHTML = '';
    vi.clearAllMocks();
});

// ---------------------------------------------------------------- escape.js
describe('safeNum coercion helper', () => {
    it('renders real numbers unchanged', async () => {
        const { safeNum } = await import('../../src/escape.js');
        expect(safeNum(88)).toBe('88');
        expect(safeNum('3')).toBe('3');
        expect(safeNum(4.5)).toBe('4.5');
        expect(safeNum(-2)).toBe('-2');
    });
    it('falls back on markup strings and nullish values', async () => {
        const { safeNum } = await import('../../src/escape.js');
        expect(safeNum(IMG)).toBe('--');
        expect(safeNum(ATTR)).toBe('--');
        expect(safeNum(null)).toBe('--');
        expect(safeNum(undefined)).toBe('--');
        expect(safeNum('', '')).toBe('');
    });
});

// -------------------------------------------------------------------- ai.js
describe('ai.js markdownToHtml escapes before formatting', () => {
    it('never emits raw markup from the AI response', async () => {
        const { markdownToHtml } = await import('../../src/ai.js');
        const html = markdownToHtml(`${IMG}\n\n## **Week 1 plan**\n- do 20 putts`);
        expect(html).not.toContain('<img');
        expect(html).toContain('&lt;img src=x');
        expect(html).toContain('<h2');
        expect(html).toContain('<strong>Week 1 plan</strong>');
        expect(html).toContain('<li');
        const probe = document.createElement('div');
        probe.innerHTML = html;
        expect(probe.querySelector('img, svg')).toBeNull();
    });
    it('still renders plain numbers and bold text normally', async () => {
        const { markdownToHtml } = await import('../../src/ai.js');
        expect(markdownToHtml('**12** putts')).toContain('<strong>12</strong> putts');
        expect(markdownToHtml('# 88')).toContain('<h1');
    });
});

// -------------------------------------------------------------- oncourse.js
describe('oncourse.js renderMarkdownLite escapes before formatting', () => {
    it('never emits raw markup from the Game Master answer', async () => {
        const { renderMarkdownLite } = await import('../../src/oncourse.js');
        const html = renderMarkdownLite(`${IMG}\n## Tip\n**keep the club face square**`);
        expect(html).not.toContain('<img');
        expect(html).toContain('&lt;img src=x');
        expect(html).toContain('<h2');
        expect(html).toContain('<strong>');
        const probe = document.createElement('div');
        probe.innerHTML = html;
        expect(probe.querySelector('img, svg')).toBeNull();
    }, 20000);

    it('still formats plain numbers', async () => {
        const { renderMarkdownLite } = await import('../../src/oncourse.js');
        expect(renderMarkdownLite('**3 putts**')).toContain('<strong>3 putts</strong>');
    }, 20000);
});

// ---------------------------------------------------------- competitions.js
describe('competitions.js renderers escape stored rule and score values', () => {
    beforeEach(async () => {
        document.body.innerHTML = `
            <div id="comp-dynamic-inputs"></div>
            <table><thead id="comp-leaderboard-head"></thead></table>
            <table><tbody id="comp-leaderboard-tbody"></tbody></table>
            <table><tbody id="comp-recent-rounds-tbody"></tbody></table>`;
        const { UI } = await import('../../src/ui.js');
        UI.compLeaderboardHead = document.getElementById('comp-leaderboard-head');
        UI.compLeaderboardTbody = document.getElementById('comp-leaderboard-tbody');
        UI.compRecentRoundsTbody = document.getElementById('comp-recent-rounds-tbody');
    });

    it('generateDynamicLogInputs: a stored pts string cannot break out of the attribute', async () => {
        const { generateDynamicLogInputs } = await import('../../src/competitions.js');
        generateDynamicLogInputs([{ name: `Rule${IMG}`, pts: ATTR }]);
        const wrap = document.getElementById('comp-dynamic-inputs');
        expect(wrap.querySelector('img, svg')).toBeNull();
        expect(wrap.querySelector('label').textContent).toContain('<img src=x');
        const input = wrap.querySelector('input.dynamic-rule-input');
        expect(input.getAttribute('data-rulepts')).toBe('0');
    });

    it('renderCompLeaderboard: stored totals, counts and names stay text', async () => {
        const { AppState } = await import('../../src/state.js');
        const { renderCompLeaderboard } = await import('../../src/competitions.js');
        AppState.currentCompData = { rules: [{ name: `R${IMG}`, pts: 1 }] };
        AppState.currentCompRounds = [{
            id: `d${ATTR}`, uid: 'u1', playerName: `P${IMG}`,
            totalPoints: ATTR, ruleCounts: { [`R${IMG}`]: IMG },
        }];
        renderCompLeaderboard();
        const body = document.getElementById('comp-leaderboard-tbody');
        const head = document.getElementById('comp-leaderboard-head');
        expect(document.querySelector('img, svg')).toBeNull();
        expect(body.textContent).toContain('<img src=x');
        // The hostile totalPoints value falls back instead of rendering raw.
        expect(body.textContent).toContain('--');
        const ths = head.querySelectorAll('th[data-sort]');
        expect(ths[ths.length - 1].getAttribute('data-sort')).toBe(`R${IMG}`);
    });

    it('renderCompLeaderboard: real numbers still render as numbers', async () => {
        const { AppState } = await import('../../src/state.js');
        const { renderCompLeaderboard } = await import('../../src/competitions.js');
        AppState.currentCompData = { rules: [{ name: 'Birdies', pts: 1 }] };
        AppState.currentCompRounds = [
            { id: 'd1', uid: 'u1', playerName: 'Alex', totalPoints: 12, ruleCounts: { Birdies: 4 } },
            { id: 'd2', uid: 'u1', playerName: 'Alex', totalPoints: 9, ruleCounts: { Birdies: 3 } },
        ];
        renderCompLeaderboard();
        const row = document.querySelector('#comp-leaderboard-tbody tr');
        expect(row.textContent).toContain('21');
        expect(row.textContent).toContain('Alex');
        expect(row.textContent).toContain('7');
    });

    it('renderRecentCompRounds: totalPoints, breakdown values and row id stay inert', async () => {
        const { AppState } = await import('../../src/state.js');
        const { renderRecentCompRounds } = await import('../../src/competitions.js');
        AppState.currentUser = { uid: 'me' };
        AppState.currentCompRounds = [{
            id: ATTR, uid: 'me', playerName: 'P', totalPoints: IMG,
            ruleCounts: { K: ATTR }, date: new Date('2026-12-15'),
        }];
        renderRecentCompRounds();
        const body = document.getElementById('comp-recent-rounds-tbody');
        expect(body.querySelector('img, svg')).toBeNull();
        // Hostile totalPoints falls back; the breakdown value renders literally.
        expect(body.textContent).toContain(ATTR);
        expect(body.textContent).toContain('--');
        const del = body.querySelector('.del-comp-round');
        // The attribute source was escaped; the parsed DOM value round-trips.
        expect(del.getAttribute('data-id')).toBe(ATTR);
    });
});

// -------------------------------------------------------------------- ui.js
describe('ui.js WHS history table escapes stored audioUrl and round id', () => {
    beforeEach(async () => {
        document.body.innerHTML = `
            <span id="record-player-name"></span>
            <div id="whs-welcome" class="hidden"></div>
            <div id="whs-empty-state" class="hidden"></div>
            <table><tbody id="history-tbody"></tbody></table>`;
        const { UI } = await import('../../src/ui.js');
        UI.historyTbody = document.getElementById('history-tbody');
        UI.recordPlayerNameEl = document.getElementById('record-player-name');
        UI.emptyState = document.getElementById('whs-empty-state');
        const { AppState } = await import('../../src/state.js');
        AppState.currentUser = { uid: 'me' };
        AppState.viewingPlayerId = 'me';
        AppState.handicapIndex = 18.0;
    });

    it('a stored audioUrl cannot break out of the data-url/data-id attributes', async () => {
        const { renderRoundsHistory } = await import('../../src/ui.js');
        renderRoundsHistory([{
            id: ATTR, uid: 'me', course: 'Keperra', adjustedGross: 88,
            date: new Date('2026-12-15'),
            audioUrl: `javascript:${ATTR}`,
        }], []);
        const body = document.getElementById('history-tbody');
        expect(body.querySelector('img, svg')).toBeNull();
        const btn = body.querySelector('.play-audio-btn');
        expect(btn).not.toBeNull();
        // The attribute source is entity-escaped (no element break-out); the
        // parsed DOM value round-trips to the raw stored string.
        expect(btn.getAttribute('data-url')).toBe(`javascript:${ATTR}`);
        expect(body.querySelector('.briefing-btn').getAttribute('data-id')).toBe(ATTR);
    });

    it('numbers still render normally in the record table', async () => {
        const { renderRoundsHistory } = await import('../../src/ui.js');
        renderRoundsHistory([{
            id: 'r1', uid: 'me', course: 'Keperra', adjustedGross: 88,
            date: new Date('2026-12-15'),
        }], []);
        const row = document.querySelector('#history-tbody tr');
        expect(row.querySelector('strong').textContent).toBe('88');
        expect(row.textContent).toContain('Keperra');
    });

    it('playHistoricalAudio only plays this project\u2019s Firebase Storage URLs', async () => {
        const { playHistoricalAudio } = await import('../../src/ui.js');
        await expect(playHistoricalAudio(`https://evil.example/${ATTR}`))
            .rejects.toThrow(/origin blocked/);
        await expect(playHistoricalAudio('http://firebasestorage.googleapis.com/v0/b/golf-handicap-tracker-b677c.firebasestorage.app/o/x'))
            .rejects.toThrow(/origin blocked/);
        const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
        const ok = 'https://firebasestorage.googleapis.com/v0/b/golf-handicap-tracker-b677c.firebasestorage.app/o/diary.webm?alt=media';
        await expect(playHistoricalAudio(ok.replace('/o/', '/%2e%2e/other-bucket/o/')))
            .rejects.toThrow(/origin blocked/);
        await expect(playHistoricalAudio(ok)).resolves.toBeUndefined();
        expect(play).toHaveBeenCalledTimes(1);
        play.mockRestore();
    });
});

// ----------------------------------------------------------------- coach.js
describe('coach.js dashboard renders student stored stats inertly', () => {
    it('keeps quoted coach IDs out of inline handlers', async () => {
        const { AppState } = await import('../../src/state.js');
        const { getDoc } = await import('firebase/firestore');
        const { bindCoachTools } = await import('../../src/coach.js');
        AppState.currentUser = { uid: 'me' };
        const id = "O'Neil" + ATTR;
        getDoc.mockResolvedValueOnce({ exists: () => true, data: () => ({ coaches: [id] }) });
        document.body.innerHTML = '<button id="btn-manage-coaches"></button><div id="manage-coaches-container"><ul id="my-coaches-list"></ul></div>';
        bindCoachTools();
        document.querySelector('button').click();
        await vi.waitFor(() => expect(document.querySelector('li button')).toBeTruthy());
        expect(document.querySelector('svg, [onclick]')).toBeNull();
        const remove = vi.spyOn(window, 'removeCoach').mockImplementation(() => {});
        document.querySelector('li button').click();
        expect(remove).toHaveBeenCalledWith(id);
        remove.mockRestore();
    });

    it('stored hostile stats in the rendered WHS rows never become elements', async () => {
        // Direct render through the real module: drive loadCoachPlayerView's
        // table branch via the mocked getDocs, then assert on the rows.
        const { AppState } = await import('../../src/state.js');
        const { bindCoachDashboard } = await import('../../src/coach.js');
        window.currentUserIsCoach = true;
        AppState.handicapIndex = 18.0;
        getDocs.mockImplementation(async (args) => {
            const name = args && args[0];
            if (name === 'whs_rounds') {
                return { forEach: fn => fn({
                    id: `r${ATTR}`,
                    data: () => ({
                        uid: 'athlete1', course: `C${IMG}`, adjustedGross: ATTR,
                        date: new Date('2026-12-15'), holesPlayed: 18,
                        stats: { putts: IMG, fwy: ATTR, gir: 9 },
                    }),
                }) };
            }
            if (name === 'users') {
                return { forEach: fn => fn({ id: 'athlete1', data: () => ({ displayName: 'Athlete One', uid: 'athlete1' }) }) };
            }
            return { empty: true, forEach: () => {} };
        });
        document.body.innerHTML = `
            <div id="coach-roster-section"></div>
            <div id="coach-player-view" class="hidden"></div>
            <div id="coach-roster-list"></div>
            <div id="coach-roster-count"></div>
            <span id="coach-view-name"></span>
            <span id="coach-view-hi"></span>
            <span id="coach-plan-name"></span>
            <div id="coach-plan-root"></div>
            <table><tbody id="coach-whs-tbody"></tbody></table>
            <span id="coach-stat-putts"></span><span id="coach-stat-fwy"></span><span id="coach-stat-gir"></span>
            <div id="coach-intent-card"></div>
            <div id="coach-student-videos"></div>
            <table><tbody id="coach-practice-tbody"></tbody></table>
            <div id="coach-drill-impact"></div>
            <div id="coach-notes-list"></div>`;
        bindCoachDashboard();
        await vi.waitFor(() => expect(document.querySelector('.athlete-view-btn')).not.toBeNull());
        document.querySelector('.athlete-view-btn').click();
        await vi.waitFor(() => expect(document.querySelectorAll('#coach-whs-tbody tr').length).toBeGreaterThan(0));
        const body = document.getElementById('coach-whs-tbody');
        expect(body.querySelector('img, svg')).toBeNull();
        const row = body.querySelector('tr');
        expect(row.textContent).toContain('<img src=x');
        // Hostile numeric fields fall back instead of rendering raw markup.
        expect(row.textContent).not.toContain('<svg');
        expect(row.textContent).toContain('9');
        // Let the still-pending view load finish while the mocks are alive,
        // so no unhandled rejection leaks into the next test.
        await new Promise(r => setTimeout(r, 200));
    });
});

describe('restored scorecards and stored shots', () => {
    beforeEach(async () => {
        const { AppState } = await import('../../src/state.js');
        AppState.currentUser = { uid: 'me' };
        AppState.currentRoundTee = 'test';
        AppState.currentRoundHoles = 9;
        AppState.currentCoursePars = [IMG];
        AppState.liveRoundGroups = [{ uid: 'me', dailyHandicap: 8, name: 'Me',
            scores: { 1: IMG }, simpleStats: { 1: { putts: ATTR } } }];
    });

    it('keeps restored par, score and putts inert in detailed review', async () => {
        const { UI } = await import('../../src/ui.js');
        const { renderDetailedReview } = await import('../../src/modules/card-render.js');
        UI.ocDetailedTbody = document.createElement('tbody');
        renderDetailedReview();
        expect(UI.ocDetailedTbody.rows).toHaveLength(9);
        expect(UI.ocDetailedTbody.querySelector('img, svg')).toBeNull();
    });

    it('keeps shot history and restored scores inert in round review', async () => {
        const { UI } = await import('../../src/ui.js');
        const { bindReviewModal } = await import('../../src/oncourse.js');
        getDocs.mockResolvedValueOnce({ forEach: fn => fn({ data: () => ({
            uid: 'me', hole: IMG, shotNumber: IMG, club: IMG, outcome: ATTR,
        }) }) });
        UI.btnOcReviewRound = document.createElement('button');
        UI.reviewRoundModal = document.createElement('div');
        UI.reviewContent = document.createElement('div');
        bindReviewModal();
        UI.btnOcReviewRound.click();
        await vi.waitFor(() => expect(UI.reviewContent.querySelector('details')).toBeTruthy());
        expect(UI.reviewContent.querySelector('img, svg')).toBeNull();
        expect(UI.reviewContent.querySelector('details').textContent).toContain('H? S?: ' + IMG + ' \u2192 ' + ATTR);
    });
});
