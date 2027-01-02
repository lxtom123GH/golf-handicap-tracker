// npm run bench:local — compare revisions with the same Node, time zone and fixtures.
// Time application work in jsdom. Exclude module imports, remote I/O and canvas drawing.
import { createHash } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { AppState, normalizeRoundDoc } from '../src/state.js';
import { initializeAppRouting } from '../src/persistence.js';
import { loadHole } from '../src/oncourse.js';
import { UI, renderTrendChart } from '../src/ui.js';
import { calculateIndex, renderTrendChart as renderWhsChart } from '../src/whs.js';
import { COURSE_DATA } from '../src/course-data.js';

vi.mock('../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {}, storage: {} }));
let chart;
vi.mock('chart.js/auto', () => ({
    default: class {
        constructor(canvas, config) { chart = config.data; }
        destroy() {}
    }
}));

const key = 'golf_round_state';
const course = 'Keperra - North (10-27)';
const tee = 'Yellow (Men)';
const pars = COURSE_DATA[course][tee].pars;
const saved = JSON.stringify({
    activeRoundId: 'round_1000', currentHole: 18, currentRoundHoles: 18,
    currentRoundCourseName: course, currentRoundTee: tee, currentCoursePars: pars,
    liveRoundGroups: Array.from({ length: 4 }, (_, i) => ({
        uid: 'p' + i, name: 'Player ' + i, dailyHandicap: i * 5, compStats: {},
        scores: Object.fromEntries(pars.map((par, h) => [h + 1, par + i % 2])),
        simpleStats: Object.fromEntries(pars.map((_, h) => [h + 1, { putts: 2 }]))
    }))
});

// Like the unbounded WHS listener, newest first, with nines and excluded cards.
const docs = Array.from({ length: 500 }, (_, i) => {
    const nine = i % 4 === 0;
    return {
        id: 'r' + i, uid: 'p0', course, slope: 124, rating: nine ? 35.5 : 71,
        holesPlayed: nine ? 9 : 18, adjustedGross: (nine ? 39 : 80) + i % 11,
        notCounting: i % 17 === 0, date: { toDate: () => new Date(Date.UTC(2026, 0, 1 - 7 * i)) }
    };
});

function measure(name, run, output, prepare = () => {}, batch = 1) {
    const times = [];
    for (let i = -3; i < 11; i++) {
        prepare();
        const start = performance.now();
        for (let j = 0; j < batch; j++) run();
        const ms = (performance.now() - start) / batch;
        if (i >= 0) times.push(ms);
    }
    times.sort((a, b) => a - b);
    const hash = createHash('sha256').update(JSON.stringify(output())).digest('hex');
    console.info(`${name}: median ${times[5].toFixed(3)} ms, n=11, batch=${batch}, sha256=${hash}`);
}

it('profiles local golf workflows', () => {
    console.info(process.version, Intl.DateTimeFormat().resolvedOptions().timeZone);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    document.body.innerHTML = `
        <div id="oc-group-scores"></div><table><tbody id="oc-leaderboard-tbody"></tbody></table>
        <table><tbody id="history-tbody"></tbody></table><canvas id="handicap-chart"></canvas>`;
    UI.historyTbody = document.getElementById('history-tbody');
    AppState.currentUser = { uid: 'p0' };
    AppState.viewingPlayerId = 'p0';
    const snapshot = () => localStorage.getItem(key);
    const initial = Object.fromEntries(Object.keys(JSON.parse(saved)).map(k => [k, AppState[k]]));
    measure('Startup / restore four-player round', initializeAppRouting, snapshot, () => {
        Object.assign(AppState, initial);
        localStorage.setItem(key, saved);
    });
    expect(AppState.activeRoundId).toBe('round_1000');
    expect(AppState.liveRoundGroups).toHaveLength(4);

    loadHole();
    const tap = button => document.querySelector('.btn-grid-' + button).click();
    tap('plus');
    expect(JSON.parse(snapshot()).liveRoundGroups[0].scores[18]).toBe(pars[17] + 1);
    tap('minus');
    measure('Score / plus and minus with autosave', () => {
        tap('plus');
        tap('minus');
    }, () => [snapshot(), document.getElementById('oc-group-scores').innerHTML,
        document.getElementById('oc-leaderboard-tbody').innerHTML]);
    expect(JSON.parse(snapshot()).liveRoundGroups[0].scores[18]).toBe(pars[17]);

    const rounds = docs.map(normalizeRoundDoc);
    let result;
    measure('500 rounds / index', () => { result = calculateIndex(rounds, 9); }, () => result, undefined, 5);
    expect(result.details.of).toBe(20);
    for (const render of [renderTrendChart, renderWhsChart]) {
        chart = null;
        measure(render === renderTrendChart ? '500 rounds / UI chart' : '500 rounds / WHS chart',
            () => render(rounds), () => chart);
        expect(chart.labels.length).toBeGreaterThan(400);
    }

    // First snapshot: usedIds renders an empty prior history, then currentRounds fills it.
    measure('500 rounds / first dashboard update', () => {
        const rows = docs.map(normalizeRoundDoc);
        const { index, usedIds } = calculateIndex(rows, 9);
        AppState.usedIds = usedIds;
        AppState.handicapIndex = index;
        AppState.currentRounds = rows;
    }, () => [UI.historyTbody.innerHTML, chart, AppState.handicapIndex, AppState.usedIds], () => {
        AppState.currentRounds = [];
        AppState.handicapIndex = 'N/A';
    });
    expect(UI.historyTbody.rows).toHaveLength(docs.length);
    log.mockRestore();
}, 120_000);
