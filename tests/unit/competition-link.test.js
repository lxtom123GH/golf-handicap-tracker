import { beforeEach, expect, it, vi } from 'vitest';
import { onSnapshot } from 'firebase/firestore';
import { UI } from '../../src/ui.js';
import { AppState } from '../../src/state.js';
import { initCompetitions } from '../../src/competitions.js';
import { bindCompQuickAdd } from '../../src/modules/event-binders.js';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('firebase/firestore', async importOriginal => ({
    ...await importOriginal(), collection: vi.fn(), query: vi.fn(), onSnapshot: vi.fn(),
    where: vi.fn(), or: vi.fn(), orderBy: vi.fn(),
}));

const regulars = [{ uid: 'pat', name: 'Pat' }];
let snapshot;
function refresh(cup = {}) {
    snapshot({ docs: [
        { id: 'cup', data: () => ({ name: 'Club Cup', defaultPlayers: regulars, ...cup }) },
        { id: 'other', data: () => ({ name: 'Other Cup' }) },
    ] });
}
function selectCup() {
    UI.ocLinkComp.value = 'cup';
    UI.ocLinkComp.dispatchEvent(new Event('change'));
}
beforeEach(() => {
    document.body.innerHTML = '<select id="comp-select"></select><select id="oc-link-comp"></select><div id="oc-comp-regulars-select"></div><button id="btn-oc-quick-add"></button>';
    UI.compSelect = document.querySelector('#comp-select');
    UI.compLeaderboardHead = document.createElement('thead');
    UI.ocLinkComp = document.querySelector('#oc-link-comp');
    UI.btnOcQuickAdd = document.querySelector('button');
    AppState.currentUser = { uid: 'player' };
    onSnapshot.mockImplementation((_query, next) => { snapshot = next; return () => {}; });
    initCompetitions();
    bindCompQuickAdd();
    refresh();
    selectCup();
});

it('keeps the competition and checked regulars through an unrelated list refresh', () => {
    const checked = document.querySelector('#oc-comp-regulars-select input');
    checked.checked = true;
    refresh({ name: 'Renamed Cup', rules: [{ name: 'Par', pts: 1 }] });
    expect(UI.ocLinkComp.value).toBe('cup');
    expect(UI.ocLinkComp.selectedOptions[0].getAttribute('data-rules')).toContain('Par');
    expect(document.querySelector('#oc-comp-regulars-select input').checked).toBe(true);
});

it('clears the regulars when the selected competition is archived', () => {
    refresh({ archived: true });
    expect(UI.ocLinkComp.value).toBe('');
    expect(document.querySelector('#oc-comp-regulars-select input')).toBeNull();
    expect(UI.btnOcQuickAdd.classList.contains('hidden')).toBe(true);
});

it('refreshes the quick-add choices if the selected competition changes its regulars', () => {
    refresh({ defaultPlayers: [{ uid: 'kim', name: 'Kim' }] });
    expect(document.querySelector('#oc-comp-regulars-select input').value).toBe('kim');
    expect(UI.ocLinkComp.value).toBe('cup');
});
