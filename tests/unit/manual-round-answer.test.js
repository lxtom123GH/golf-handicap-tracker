// Drive the shipped form with independent control of each setDoc answer.
// Real storage, rules, reload and touch input are covered in manual-round-truth.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { setImmediate as turn } from 'node:timers/promises';
import { getDoc, setDoc } from 'firebase/firestore';
import { AppState } from '../../src/state.js';
import { UI } from '../../src/ui.js';
import { addRound } from '../../src/whs.js';
import { bindWHSForm } from '../../src/app-v4.js';

vi.mock('../../src/auth-v2.js', () => ({ setupAuthUI() {} }));
vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('../../src/ui.js', () => ({ UI: {} }));
vi.mock('firebase/firestore', async importOriginal => ({
    ...await importOriginal(),
    collection: (_, name) => name, query: vi.fn(), onSnapshot: vi.fn(),
    doc: collection => ({ id: 'id-' + setDoc.mock.calls.length, collection }),
    getDoc: vi.fn(), setDoc: vi.fn(), serverTimestamp: () => 'timestamp',
}));

const html = readFileSync(__dirname + '/../../index.html', 'utf8');
const source = new DOMParser().parseFromString(html, 'text/html');
const $ = id => document.getElementById(id);
const tee = 'Keperra - Old (1-18)|Yellow (Men)';
const day = '2026-08-16';
const change = id => $(id).dispatchEvent(new Event('change'));
const submit = () => UI.addRoundForm.dispatchEvent(new Event('submit', { cancelable: true }));
const button = () => UI.addRoundForm.querySelector('[type=submit]');
const toast = () => $('round-save-toast').classList.contains('hidden') ? '' : $('round-save-toast').textContent;
const visibleStatus = () => [...document.querySelectorAll('[role=status]')]
    .filter(el => !el.closest('.hidden, [hidden]')).map(el => el.textContent).join(' ');
let writes, page;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.spyOn(window, 'alert').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    page = new AbortController();
    const listen = window.addEventListener.bind(window);
    vi.spyOn(window, 'addEventListener').mockImplementation((type, handler) =>
        listen(type, handler, { signal: page.signal }));
    writes = [];
    setDoc.mockReset().mockImplementation((ref, row) => {
        const reply = Promise.withResolvers();
        writes.push({ ref, row, ...reply });
        return reply.promise;
    });
    getDoc.mockResolvedValue({ exists: () => true, data: () => ({ indexHistory: [] }) });
    document.body.replaceChildren(...['tab-whs', 'btn-oc-log-past-round', 'round-save-toast']
        .map(id => document.importNode(source.getElementById(id), true)));
    Object.assign(UI, {
        playerSelect: $('player-select'), recordPlayerNameEl: $('record-player-name'),
        readonlyWarningContainer: $('readonly-warning-container'),
        addRoundForm: $('add-round-form'), addRoundContainer: $('add-round-container'),
    });
    UI.playerSelect.innerHTML = '<option value="me">Me</option><option value="other">Other</option>';
    AppState.currentUser = { uid: 'me' };
    AppState.viewingPlayerId = 'me';
    AppState.handicapIndex = 18;
    bindWHSForm();
    $('btn-oc-log-past-round').click();
    $('date').value = day;
    $('course-select').value = tee;
    change('course-select');
    document.querySelector('[value=manual-ags]').click();
    $('score').value = '88';
    $('stat-putts').value = '31';
});
afterEach(() => {
    page.abort();
    vi.restoreAllMocks();
    vi.useRealTimers();
});

it('default dispatch stays prompt with the same row and rejection log', async () => {
    expect(await addRound('Club', 72, 120, 88, null, false, { datePlayed: day })).toBe(true);
    expect(writes[0].row).toEqual({
        uid: 'me', course: 'Club', rating: 72, slope: 120, adjustedGross: 88,
        date: new Date(day + 'T00:00:00'), createdAt: 'timestamp',
        notCounting: false, holesPlayed: 18, visibility: 'private',
    });
    writes[0].reject('denied');
    await turn();
    expect(console.error).toHaveBeenCalledWith('Cloud Save Fail (addRound):', 'denied');
});

it('opt-in gives the exact id and the original rejectable answer', async () => {
    const result = await addRound('Club', 72, 120, 88, null, false, { withAnswer: true });
    expect(result.id).toBe(writes[0].ref.id);
    expect(result.answer).toBe(writes[0].promise);
    writes[0].reject('denied');
    await expect(result.answer).rejects.toBe('denied');
});

it('two submits in the same turn issue one write', async () => {
    submit();
    submit();
    await turn();
    expect(writes).toHaveLength(1);
    writes[0].resolve();
    await turn();
    expect(toast()).toMatch(/Round saved/);
});

it('silence never unlocks or resends, even after close and reopen, then a late answer confirms', async () => {
    submit();
    await turn();
    const early = toast();
    $('btn-close-log-round').click();
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    $('btn-oc-log-past-round').click();
    expect(early).toBe('');
    expect(visibleStatus()).toMatch(/not confirmed|waiting/i);
    expect($('score').value).toBe('88');
    expect(button().disabled).toBe(true);
    submit();
    await turn();
    expect($('score').value).toBe('88');
    expect(writes).toHaveLength(1);
    writes[0].resolve();
    await turn();
    expect(toast()).toMatch(/Round saved/);
    expect($('score').value).toBe('');
    expect($('mode-manual-ags').classList.contains('hidden')).toBe(true);
    expect($('mode-hole-by-hole').classList.contains('hidden')).toBe(false);
});

it('a refused card remains editable and retry requires a tap', async () => {
    submit();
    await turn();
    const early = toast();
    writes[0].reject('denied');
    await turn();
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(writes).toHaveLength(1);
    expect([early, $('score').value]).toEqual(['', '88']);
    expect(visibleStatus()).toMatch(/88.*Keperra.*2026-08-16/);
    expect($('stat-putts').value).toBe('31');
    expect($('score').disabled || $('score').readOnly).toBe(false);
    button().click();
    expect(writes).toHaveLength(2);
    expect(writes[1].row).toEqual(writes[0].row);
    writes[1].resolve();
    await turn();
    expect(toast()).toMatch(/Round saved/);
});

it.each(['refused', 'confirmed'])('late %s answer identifies the earlier card and leaves the next alone', async result => {
    submit();
    await turn();
    await vi.advanceTimersByTimeAsync(60_000);
    if (UI.addRoundContainer.classList.contains('hidden')) {
        $('btn-oc-log-past-round').click();
    } else {
        const next = [...UI.addRoundForm.querySelectorAll('button')].find(b => /different round/i.test(b.textContent));
        expect(next, 'a separate action for a different round').toBeTruthy();
        next.click();
    }
    expect($('score').value).toBe('');
    expect($('date').value).toBeTruthy();
    $('course-select').value = tee;
    change('course-select');
    document.querySelector('[value=manual-ags]').click();
    $('score').value = '91';
    if (result === 'refused') writes[0].reject('denied');
    else writes[0].resolve();
    await turn();
    expect(visibleStatus()).toMatch(/88.*Keperra.*2026-08-16/);
    expect(visibleStatus()).toMatch(result === 'refused' ? /refused|not saved|could not save/i : /saved/i);
    expect(UI.addRoundContainer.classList.contains('hidden')).toBe(false);
    expect($('score').value).toBe('91');
    expect(button().disabled).toBe(false);
    expect(writes).toHaveLength(1);
});

it.each(['view', 'account'])('a changed %s never inherits the card or its answer', async kind => {
    submit();
    await turn();
    if (kind === 'account') AppState.currentUser = { uid: 'other' };
    UI.playerSelect.value = 'other';
    change('player-select');
    expect(writes.map(w => w.row.uid)).toEqual(['me']);
    if (kind === 'account') {
        $('btn-oc-log-past-round').click();
        expect($('score').value).toBe('');
        expect($('stat-putts').value).toBe('');
        $('score').value = '92';
    } else expect(UI.addRoundContainer.classList.contains('hidden')).toBe(true);
    writes[0].resolve();
    await turn();
    expect(visibleStatus()).toBe('');
    expect(window.alert).not.toHaveBeenCalled();
    if (kind === 'account') expect($('score').value).toBe('92');
});

it('a refusal while viewing a student is only visible when the owner reopens', async () => {
    submit();
    await turn();
    UI.playerSelect.value = 'other';
    change('player-select');
    writes[0].reject('denied');
    await turn();
    expect(visibleStatus()).toBe('');
    expect(window.alert).not.toHaveBeenCalled();
    $('btn-oc-log-past-round').click();
    expect(visibleStatus()).toMatch(/88.*Keperra/);
    expect($('score').value).toBe('88');
    expect(button().disabled).toBe(false);
});

it('index publication cannot rewrite the submitted Stableford card while waiting', async () => {
    $('entry-handicap-category').value = 'men';
    document.querySelector('[value=total-stableford]').click();
    $('total-stableford-pts').value = '36';
    await turn();
    submit();
    await turn();
    expect(writes[0].row.adjustedGross).toBe(89);
    AppState.handicapIndex = 12;
    window.dispatchEvent(new Event('index-history-changed'));
    await turn();
    expect($('score').value).toBe('89');
    expect($('total-stableford-pts').value).toBe('36');
});
