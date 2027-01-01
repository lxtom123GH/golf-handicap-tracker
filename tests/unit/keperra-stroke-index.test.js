// @vitest-environment node
import { expect, it } from 'vitest';
import { COURSE_DATA } from '../../src/course-data.js';

// Keperra Country Golf Club, men's "New Index", 2026-12-28.
// https://www.keperragolf.com.au/cms/stroke-index
// Keep the published playing orders independent of the app's course tables.
const club = [
    {
        name: 'Old', range: '1-18',
        holes: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
        pars: [5, 4, 4, 3, 5, 3, 4, 3, 5, 4, 5, 3, 5, 4, 4, 4, 3, 4],
        index: [9, 10, 13, 14, 15, 18, 8, 17, 7, 4, 16, 6, 12, 11, 3, 2, 5, 1],
    },
    {
        name: 'North', range: '10-27',
        holes: [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27],
        pars: [4, 5, 3, 5, 4, 4, 4, 3, 4, 4, 4, 4, 4, 5, 4, 3, 4, 3],
        index: [2, 15, 11, 12, 13, 7, 3, 9, 1, 16, 5, 10, 6, 8, 4, 17, 18, 14],
    },
    {
        name: 'West', range: '19-9',
        holes: [19, 20, 21, 22, 23, 24, 25, 26, 27, 1, 2, 3, 4, 5, 6, 7, 8, 9],
        pars: [4, 4, 4, 4, 5, 4, 3, 4, 3, 5, 4, 4, 3, 5, 3, 4, 3, 5],
        index: [14, 1, 6, 2, 5, 3, 16, 18, 13, 8, 10, 9, 12, 11, 17, 7, 15, 4],
    },
];

for (const { name, range, holes, pars, index } of club) {
    const front = index.slice(0, 9);
    const ranks = front.map(si => 1 + front.filter(other => other < si).length);
    for (const [course, chart, colours] of [
        [`Keperra - ${name} (${range})`, index, ['Blue', 'Yellow']],
        [`Keperra – ${name} Course (9 holes)`, ranks, ['Blue', 'White']],
    ]) {
        for (const colour of colours) {
            it(`${course} ${colour} matches the club order, pars and stroke allocation`, () => {
                const tee = COURSE_DATA[course][`${colour} (Men)`];
                const expectedPars = pars.slice(0, chart.length);
                expect(tee.physicalHoles).toEqual(holes.slice(0, chart.length));
                expect(tee.pars).toEqual(expectedPars);
                expect(tee.par).toBe(expectedPars.reduce((sum, par) => sum + par, 0));
                expect(tee.strokeIndex).toEqual(chart);
            });
        }
    }
}
