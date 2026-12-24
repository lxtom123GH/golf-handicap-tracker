import { describe, it, expect, vi } from 'vitest';
const { getDoc, getDocs, query, collection, limit, addDoc } = vi.hoisted(() => ({ addDoc: vi.fn(), getDoc: vi.fn(), getDocs: vi.fn(), query: vi.fn((...args) => args), collection: vi.fn((db, name) => name), limit: vi.fn(n => ({ limit: n })) }));
vi.mock('../../src/firebase-config.js', () => ({ db:{}, functions:{} }));
vi.mock('firebase/firestore', () => ({ getDoc, collection,query,where:vi.fn(),getDocs,doc:vi.fn(),updateDoc:vi.fn(),addDoc,serverTimestamp:vi.fn(),orderBy:vi.fn(),limit,arrayUnion:vi.fn(),arrayRemove:vi.fn() }));
vi.mock('firebase/functions', () => ({ httpsCallable:vi.fn() }));
vi.mock('../../src/ui.js', () => ({ UI:{} }));
vi.mock('../../src/state.js', () => ({ AppState:{currentUser:{uid:'synthetic-player'}} }));
vi.mock('../../src/ai.js', () => ({ generateAIResponse:vi.fn() }));
vi.mock('../../src/analytics.js', () => ({ aggregateShotPatterns:vi.fn() }));
vi.mock('../../src/modules/hole-plan-card.js', () => ({ mountHolePlanCard:vi.fn() }));
vi.mock('../../src/modules/intent-render.js', () => ({ renderIntentPanel:vi.fn() }));
vi.mock('../../src/videos.js', () => ({ renderVideoLibrary: vi.fn() }));
import { bindCoachTools, bindCoachDashboard } from '../../src/coach.js';

describe('coach roster differential trend', () => {
    const level = count => Array(count).fill(82);
    it.each([
        ...[4, 5, 6, 7, 8, 9, 10].map(n => [level(n), 'Stable']),
        [[78, 78, 84, 84, 84], 'Improving'],
        [[84, 84, 78, 78, 78], 'Declining'],
        [[82, 82, 82, 82, 88], 'Improving'],
    ])('classifies scores %j as %s', async (scores, expected) => {
        document.body.innerHTML = '<div id="coach-roster-list"></div>';
        getDoc.mockResolvedValue({ exists: () => false });
        const athlete = { id: 'trend-player', data: () => ({ displayName: 'Athlete' }) };
        const rounds = scores.map((adjustedGross, i) => ({
            id: String(i), data: () => ({ rating: 72, slope: 113, adjustedGross, holesPlayed: 18 }),
        }));
        getDocs.mockImplementation(async ([name]) => name === 'users' ? [athlete] : rounds);
        window.currentUserIsCoach = true;
        bindCoachDashboard();
        await vi.waitFor(() => expect(document.querySelector('.coach-roster-card')).not.toBeNull());
        expect(document.querySelector('.coach-roster-card .status-badge').textContent).toContain(expected);
    });
});

describe('coach list state copy', () => {
    it('replaces loading with a safe recovery message after a read fails', async () => {
        document.body.innerHTML='<button id="btn-manage-coaches">Manage</button><div id="manage-coaches-container"><ul id="my-coaches-list"></ul></div>';
        getDoc.mockRejectedValueOnce(new Error('SENSITIVE_DIAGNOSTIC'));
        bindCoachTools();
        document.getElementById('btn-manage-coaches').click();
        const list=document.getElementById('my-coaches-list');
        await vi.waitFor(() => expect(list.textContent).toMatch(/Could not load/));
        expect(list.textContent).toMatch(/reopen|try again/);
        expect(list.textContent).not.toMatch(/Loading|SENSITIVE_DIAGNOSTIC/);
    });
});

it('shows which side of a drill comparison has no recorded observations', async () => {
    document.body.innerHTML = '<div id="coach-roster-list"></div><div id="coach-view-name"></div><div id="coach-drill-impact"></div>';
    const timestamp = day => ({ toDate: () => new Date(2026, 0, day) });
    const snap = data => {
        const docs = data.map((value, i) => ({ id: String(i), data: () => value }));
        return { docs, empty: !docs.length, forEach: fn => docs.forEach(fn) };
    };
    const rounds = [1, 2, 4, 5].map(day => ({
        date: timestamp(day), stats: { putts: 30, gir: day < 3 ? null : 0, fwy: null },
    }));
    collection.mockImplementation((_db, ...path) => path.join('/'));
    getDoc.mockResolvedValue({ exists: () => false });
    getDocs.mockImplementation(async ([path]) => {
        if (path === 'users') return snap([{ displayName: 'Player' }]);
        if (path.endsWith('/assignedDrills')) return snap([{ completed: true, completedAt: timestamp(3) }]);
        return snap(path === 'whs_rounds' ? rounds : []);
    });
    window.currentUserIsCoach = true;
    bindCoachDashboard();
    await vi.waitFor(() => expect(document.querySelector('.athlete-view-btn')).not.toBeNull());
    document.querySelector('.athlete-view-btn').click();
    const panel = document.getElementById('coach-drill-impact');
    await vi.waitFor(() => expect(panel.textContent).toContain('Putts/18'));
    expect(panel.textContent).toMatch(/GIR\/18: Not recorded → 0/);
    expect(panel.textContent).toMatch(/FIR\/18: Not recorded/);
});

async function renderRoster(displayName) {
    document.body.innerHTML = '<div id="coach-roster-list"></div><div id="coach-view-name"></div>';
    getDoc.mockResolvedValue({ exists: () => false });
    const empty = { forEach: () => {} };
    getDocs.mockImplementation(async args => args[0] === 'users'
        ? { forEach: fn => fn({ id: 'athlete', data: () => ({ displayName }) }) } : empty);
    query.mockClear();
    window.currentUserIsCoach = true;
    bindCoachDashboard();
    await vi.waitFor(() => expect(document.querySelector('.athlete-view-btn')).not.toBeNull());
}

it('shows the complete first character in a roster avatar', async () => {
    await renderRoster('𠮷田 美咲');
    expect(document.querySelector('.coach-roster-card .avatar').textContent).toBe('𠮷');
});

// PR #17 review, 13 Oct, P3 (issuecomment-6146051522).
it('bounds practice history independently of the complete WHS pairing record', async () => {
    await renderRoster('Test Athlete');
    document.querySelector('.athlete-view-btn').click();
    await vi.waitFor(() => expect(query.mock.calls.some(args => args[0] === 'practice_rounds')).toBe(true));
    const practiceQuery = query.mock.calls.find(args => args[0] === 'practice_rounds');
    expect(practiceQuery).toContainEqual({ limit: 10 });
    expect(query.mock.calls.filter(args => args[0] === 'whs_rounds').every(args => !args.some(arg => arg?.limit))).toBe(true);
});

describe('coach drafts when switching athletes', () => {
    const field = id => document.getElementById(id);
    const note = () => field('coach-note-input');
    const drill = () => field('coach-drill-assign-name');
    const details = () => field('coach-drill-assign-notes');
    const back = () => field('btn-coach-back').click();
    const open = index => document.querySelectorAll('.athlete-view-btn')[index].click();

    async function setup() {
        document.body.innerHTML = `
            <section><div id="coach-roster-list"></div></section>
            <div id="coach-player-view"><span id="coach-view-name"></span>
                <button id="btn-coach-back"></button>
                <textarea id="coach-note-input"></textarea><button id="btn-save-coach-note"></button>
                <input id="coach-drill-assign-name"><textarea id="coach-drill-assign-notes"></textarea>
                <button id="btn-assign-drill"></button><span id="assign-drill-msg"></span>
            </div>`;
        const athletes = ['A', 'B'].map(id => ({ id, data: () => ({ displayName: id }) }));
        getDoc.mockResolvedValue({ exists: () => false });
        getDocs.mockImplementation(async ([name]) => name === 'users' ? athletes : []);
        window.currentUserIsCoach = true;
        bindCoachDashboard();
        await vi.waitFor(() => expect(document.querySelectorAll('.athlete-view-btn')).toHaveLength(2));
        open(0);
    }

    it('lets the coach keep editing or explicitly discard before opening B', async () => {
        await setup();
        const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
        try {
            note().value = 'Note for A';
            drill().value = 'Drill for A';
            details().value = 'Instructions for A';
            back();
            expect(field('coach-player-view').classList.contains('hidden')).toBe(false);
            expect(note().value).toBe('Note for A');
            back();
            open(1);
            expect([note().value, drill().value, details().value]).toEqual(['', '', '']);
            addDoc.mockClear();
            field('btn-save-coach-note').click();
            field('btn-assign-drill').click();
            expect(addDoc).not.toHaveBeenCalled();
        } finally {
            confirm.mockRestore();
        }
    });

    it('keeps B’s drafts and feedback intact when both writes for A finish', async () => {
        await setup();
        let acknowledge;
        const pending = new Promise(resolve => { acknowledge = resolve; });
        addDoc.mockReturnValue(pending);
        const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
        try {
            note().value = 'A note';
            drill().value = 'A drill';
            field('btn-save-coach-note').click();
            field('btn-assign-drill').click();
            back();
            open(1);
            note().value = 'B note';
            drill().value = 'B drill';
            details().value = 'B details';
            acknowledge();
            await pending;
            expect([note().value, drill().value, details().value]).toEqual(['B note', 'B drill', 'B details']);
            expect(field('assign-drill-msg').textContent).toBe('');
        } finally {
            confirm.mockRestore();
        }
    });

    it.for(['note', 'drill'])('reports A’s refused %s after Back without changing B’s form', async (kind, { onTestFinished }) => {
        const player = 'Alex <A> & Co';
        getDocs.mockResolvedValueOnce([player, 'Blair'].map((displayName, i) => ({
            id: 'athlete-' + i, data: () => ({ displayName })
        })));
        await setup();
        const notice = vi.spyOn(window, 'alert').mockImplementation(() => {});
        const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
        onTestFinished(() => { notice.mockRestore(); confirm.mockRestore(); });
        const write = Promise.withResolvers();
        addDoc.mockReturnValueOnce(write.promise);
        const draft = kind === 'note' ? ['Try <b>slow</b> & steady'] : ['<Putting>', 'Aim < 3 feet\nRepeat twice'];
        if (kind === 'note') {
            note().value = draft[0];
            field('btn-save-coach-note').click();
        } else {
            [drill().value, details().value] = draft;
            field('btn-assign-drill').click();
        }
        back();
        open(1);
        note().value = 'B note';
        drill().value = 'B drill';
        details().value = 'B details';
        field('assign-drill-msg').textContent = 'B feedback';
        write.reject({ code: 'permission-denied', message: 'SENSITIVE_DIAGNOSTIC' });
        await expect(write.promise).rejects.toMatchObject({ code: 'permission-denied' });

        expect(notice).toHaveBeenCalledOnce();
        const [message] = notice.mock.calls[0];
        expect(message).toContain(player);
        for (const text of draft) expect(message).toContain(text);
        expect(message).not.toMatch(/Blair|SENSITIVE_DIAGNOSTIC/);
        expect([note().value, drill().value, details().value]).toEqual(['B note', 'B drill', 'B details']);
        expect(field('assign-drill-msg').textContent).toBe('B feedback');
    });

    it('keeps refused drafts and shows both errors while still on A', async ({ onTestFinished }) => {
        await setup();
        const notice = vi.spyOn(window, 'alert').mockImplementation(() => {});
        onTestFinished(() => notice.mockRestore());
        const denied = { code: 'permission-denied', message: 'SENSITIVE_DIAGNOSTIC' };
        addDoc.mockRejectedValueOnce(denied).mockRejectedValueOnce(denied);
        note().value = 'A note';
        drill().value = 'A drill';
        details().value = 'A details';
        field('btn-save-coach-note').click();
        field('btn-assign-drill').click();
        await Promise.resolve();

        expect([note().value, drill().value, details().value]).toEqual(['A note', 'A drill', 'A details']);
        expect(notice).toHaveBeenCalledWith(expect.stringMatching(/cannot complete/i));
        expect(field('assign-drill-msg').textContent).toMatch(/cannot complete/i);
    });

    it.for([
        { outcome: 'unsubmitted', next: ['Chipping', 'Use a wedge'] },
        { outcome: 'refused', next: ['Chipping', 'Aim < 3 feet'] },
        { outcome: 'accepted', next: ['<Putting>', 'Aim for the fringe'] },
    ])('shows the first refused drill when the next draft is $outcome on A', async ({ outcome, next }, { onTestFinished }) => {
        await setup();
        const notice = vi.spyOn(window, 'alert').mockImplementation(() => {});
        onTestFinished(() => notice.mockRestore());
        const first = Promise.withResolvers();
        const second = Promise.withResolvers();
        const denied = { code: 'permission-denied' };
        addDoc.mockReturnValueOnce(first.promise);
        drill().value = '<Putting>';
        details().value = 'Aim < 3 feet';
        field('btn-assign-drill').click();
        [drill().value, details().value] = next;
        if (outcome !== 'unsubmitted') {
            addDoc.mockReturnValueOnce(second.promise);
            field('btn-assign-drill').click();
        }

        first.reject(denied);
        await expect(first.promise).rejects.toBe(denied);
        expect(notice).toHaveBeenCalledWith(expect.stringContaining('drill to A.'));
        expect(notice.mock.calls[0][0]).toContain('<Putting>\nAim < 3 feet');
        expect(field('assign-drill-msg').textContent).toBe('');
        expect([drill().value, details().value]).toEqual(next);

        if (outcome === 'refused') {
            second.reject(denied);
            await expect(second.promise).rejects.toBe(denied);
            expect(field('assign-drill-msg').textContent).toMatch(/cannot complete/i);
            expect([drill().value, details().value]).toEqual(next);
        } else if (outcome === 'accepted') {
            second.resolve();
            await second.promise;
            expect(field('assign-drill-msg').textContent).toMatch(/assigned/i);
            expect([drill().value, details().value]).toEqual(['', '']);
        }
        expect(notice).toHaveBeenCalledOnce();
    });

    it('keeps drill feedback cleared when an assignment succeeds on the roster after Back', async ({ onTestFinished }) => {
        await setup();
        const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
        onTestFinished(() => confirm.mockRestore());
        const write = Promise.withResolvers();
        addDoc.mockReturnValueOnce(write.promise);
        drill().value = 'Putting';
        field('btn-assign-drill').click();
        back();
        write.resolve();
        await write.promise;

        expect(field('coach-player-view').classList.contains('hidden')).toBe(true);
        expect(field('assign-drill-msg').textContent).toBe('');
    });

    it('includes the refused note in the alert after the coach retypes it on A', async ({ onTestFinished }) => {
        await setup();
        const notice = vi.spyOn(window, 'alert').mockImplementation(() => {});
        onTestFinished(() => notice.mockRestore());
        addDoc.mockRejectedValueOnce({ code: 'permission-denied' });
        note().value = 'Original note';
        field('btn-save-coach-note').click();
        note().value = 'New note';
        await Promise.resolve();

        expect(notice).toHaveBeenCalledWith(expect.stringContaining('Original note'));
        expect(note().value).toBe('New note');
    });

    it('keeps newer typing on A when the submitted note saves', async () => {
        await setup();
        addDoc.mockResolvedValueOnce({});
        note().value = 'Original note';
        field('btn-save-coach-note').click();
        note().value = 'New note';
        await Promise.resolve();

        expect(note().value).toBe('New note');
    });

    it.each([
        ['Chipping', 'Ten reps'],
        ['Putting', 'Five reps'],
    ])('keeps the edited drill on A (%s, %s) when the assignment succeeds', async (name, notes) => {
        await setup();
        addDoc.mockResolvedValueOnce({});
        drill().value = 'Putting';
        details().value = 'Ten reps';
        field('btn-assign-drill').click();
        drill().value = name;
        details().value = notes;
        await Promise.resolve();

        expect([drill().value, details().value]).toEqual([name, notes]);
    });

    it('explains that leaving clears the form but cannot cancel a submission', async ({ onTestFinished }) => {
        await setup();
        const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
        onTestFinished(() => confirm.mockRestore());
        const write = Promise.withResolvers();
        addDoc.mockReturnValueOnce(write.promise);
        note().value = 'Submitted';
        field('btn-save-coach-note').click();
        drill().value = 'Unsubmitted';
        back();
        write.resolve();
        await write.promise;
        const [prompt] = confirm.mock.calls[0];
        expect(prompt).toMatch(/clear the form/i);
        expect(prompt).toMatch(/(won[’']t|will not|does not) cancel/i);
        expect(prompt).not.toMatch(/discard/i);
    });

    it('clears acknowledged drafts and removes drill feedback on Back', async () => {
        await setup();
        addDoc.mockResolvedValueOnce({}).mockResolvedValueOnce({});
        note().value = 'A note';
        drill().value = 'A drill';
        details().value = 'A details';
        field('btn-save-coach-note').click();
        field('btn-assign-drill').click();
        await Promise.resolve();

        expect([note().value, drill().value, details().value]).toEqual(['', '', '']);
        expect(field('assign-drill-msg').textContent).toMatch(/assigned/i);
        back();
        expect(field('assign-drill-msg').textContent).toBe('');
    });
});
