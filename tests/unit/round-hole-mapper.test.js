import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { COURSE_DATA } from '../../src/course-data.js';
import { AppState } from '../../src/state.js';
import { bindHoleMapper } from '../../src/modules/event-binders.js';
import { mountHoleMapper } from '../../src/hole-mapper.js';

vi.mock('../../src/ui.js', () => ({ UI: {} }));
vi.mock('../../src/whs.js', () => ({ calculateDailyHandicap: vi.fn() }));
vi.mock('../../src/guests.js', () => ({ isGuestId: vi.fn() }));
vi.mock('../../src/hole-mapper.js', () => ({ mountHoleMapper: vi.fn() }));

it('Map this hole opens all 108 mapped Keperra positions and no substitute for the other 54', async () => {
    const course = JSON.parse(readFileSync('public/courses/keperra.json', 'utf8'));
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => course })));
    document.body.innerHTML = '<button id="btn-oc-map-hole"></button><div id="hole-mapper"></div>';
    document.querySelector('#hole-mapper').scrollIntoView = vi.fn();
    const listener = vi.spyOn(document.querySelector('button'), 'addEventListener');
    bindHoleMapper();
    const open = listener.mock.calls.find(([event]) => event === 'click')[1];
    let total = 0, correct = 0, wrong = 0, missed = 0;
    try {
        for (const [name, tees] of Object.entries(COURSE_DATA)) {
            if (!name.includes('Keperra')) continue;
            AppState.currentRoundCourseName = name;
            for (const [tee, data] of Object.entries(tees)) {
                AppState.currentRoundTee = tee;
                for (const [i, physical] of data.physicalHoles.entries()) {
                    AppState.currentHole = i + 1;
                    mountHoleMapper.mockClear();
                    await open();
                    total++;
                    const shown = mountHoleMapper.mock.calls[0]?.[0];
                    if (!shown) {
                        if (course.holes[physical]) missed++;
                    } else if (shown.hole === course.holes[physical] && shown.holeNumber === physical) correct++;
                    else wrong++;
                }
            }
        }
        expect({ total, correct, wrong, missed }).toEqual({ total: 162, correct: 108, wrong: 0, missed: 0 });

        AppState.currentRoundCourseName = 'Keperra – West Course (9 holes)';
        AppState.currentRoundTee = null;
        AppState.currentHole = 1;
        mountHoleMapper.mockClear();
        await open();
        expect(mountHoleMapper).toHaveBeenCalledWith(expect.objectContaining({ holeNumber: 19 }));
    } finally {
        vi.unstubAllGlobals();
    }
});
