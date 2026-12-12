import { test, expect } from '@playwright/test';
import { findDocs } from '../helpers/emulator.js';
import { course, tee, events, rounds, replay, savedCard } from './rounds.js';
import { setup, play } from './driver.js';

const read = page => page.evaluate(() => JSON.parse(localStorage.getItem('golf_round_state')));
const cards = group => group.map(({ uid, scores, simpleStats }) => ({
    uid, scores,
    putts: Object.fromEntries(Object.entries(simpleStats).filter(([, s]) => s.putts != null).map(([h, s]) => [h, s.putts])),
}));
const shots = list => list.map(({ hole, shotNumber, lineFrame }) => ({ hole, shotNumber, physicalHole: lineFrame?.physicalHole }));

for (const round of rounds) {
    test(`${round.name} control`, async ({ page, context }, info) => {
        const log = events(round);
        await info.attach('events.json', { body: JSON.stringify(log), contentType: 'application/json' });
        await context.setGeolocation({ latitude: -27.4136, longitude: 152.9465, accuracy: 40 });
        const uids = await setup(page, round);
        let id;
        await replay(log, async (input, expected) => {
            await play(page, input);
            const { hole, action } = input;
            const live = await read(page);
            if (action === 'start') {
                id = live.activeRoundId;
                expect(id).toMatch(/^round_\d+$/);
            }
            expect(live).toMatchObject({
                activeRoundId: id, currentRoundCourseName: course, currentRoundTee: tee,
                currentRoundHoles: 9, currentRoundStartHole: round.start, currentHole: hole,
            });
            const group = expected.players.map((p, i) => ({ ...p, uid: uids[i] }));
            expect(cards(live.liveRoundGroups)).toEqual(group);
            expect(shots(live.currentHoleShots)).toEqual(expected.shots.filter(s => s.hole === hole));
            if (action !== 'save') {
                await expect(page.locator('#oc-play-map canvas')).toHaveAttribute('data-hole', String(hole + 18));
                await expect(page.locator('#oc-group-scores .oc-score-value')).toHaveText(group.map(p => String(p.scores[hole] || 0)));
            } else {
                const backups = await page.evaluate(() => Object.keys(localStorage)
                    .filter(k => k.startsWith('round_backup_')).map(k => JSON.parse(localStorage[k])));
                expect(backups).toMatchObject([{ roundId: id, course }]);
                expect(cards(backups[0].players)).toEqual(group);
                for (const p of group) {
                    await expect.poll(() => findDocs('whs_rounds', 'uid', p.uid))
                        .toMatchObject([{ _id: `${id}_${p.uid}`, uid: p.uid, ...savedCard(p) }]);
                }
                expect(shots(await findDocs('shots', 'uid', uids[0]))).toEqual(expected.shots);
            }
        });
        console.log(`${info.title} passed ${log.length} events`);
    });
}
