import { test, expect } from '@playwright/test';
import { findDocs } from '../helpers/emulator.js';
import { course, tee, events, rounds, replay, savedCard, shots, teeDrawing } from './rounds.js';
import { instrument, interrupt, scenarios } from './interrupt.js';
import { setup, play } from './driver.js';
import { checkQueue } from './queue.js';

const read = page => page.evaluate(() => JSON.parse(localStorage.getItem('golf_round_state')));
const cards = group => group.map(({ uid, scores, simpleStats }) => ({
    uid, scores,
    putts: Object.fromEntries(Object.entries(simpleStats).filter(([, s]) => s.putts != null).map(([h, s]) => [h, s.putts])),
}));

for (const scenario of scenarios) for (const round of rounds) {
    test(`${round.name} ${scenario}`, async ({ page, context }, info) => {
        const log = events(round);
        const at = Number(process.env.REPLAY_AT || 0);
        if (process.env.REPLAY_AT && !log.some(e => e.step === at)) throw new Error('Invalid REPLAY_AT');
        await info.attach('events.json', { body: JSON.stringify(log), contentType: 'application/json' });
        await context.setGeolocation({ latitude: -27.4136, longitude: 152.9465, accuracy: 40 });
        await instrument(page, scenario);
        const uids = await setup(page, round);
        await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
        let id, peer, interrupted = 0;
        const drawings = [];
        await replay(log, async (input, expected) => {
            const { hole, action } = input;
            const inject = scenario !== 'control' && (!at || at === input.step);
            const offline = inject && (scenario === 'offline'
                || (action === 'save' && ['kill', 'reload', 'quota'].includes(scenario)));
            const quota = inject && scenario === 'quota';
            if (quota) {
                await page.evaluate(backup => { window.quotaFault = { hits: 0, backup }; }, action === 'save');
            }
            if (inject && scenario === 'two-tabs' && !peer && input.step > 1) {
                ({ peer } = await interrupt(page, scenario));
            }
            if (offline && action !== 'start') await context.setOffline(true);
            await play(page, input);
            if (offline && action === 'start') await context.setOffline(true);
            const before = await read(page);
            expect(before, 'live snapshot before interruption').not.toBeNull();
            if (action === 'start') {
                id = before.activeRoundId;
                expect(id).toMatch(/^round_\d+$/);
            }
            const group = expected.players.map((p, i) => ({ ...p, uid: uids[i] }));
            if (action === 'shot') drawings.push(teeDrawing(before.currentHoleShots.at(-1)));
            const history = expected.shots.map((s, i) => {
                const { id: shotId, lineActual, origin, bearing } = drawings[i];
                return { ...s, uid: uids[0], roundId: id, id: shotId, lineActual,
                    lineFrame: { ...s.lineFrame, origin, bearing } };
            });
            const chain = history.filter(s => s.hole === hole);
            expect(cards(before.liveRoundGroups), 'local cards after input').toEqual(group);
            expect(shots(before.currentHoleShots), 'local shots after input').toEqual(chain);
            const queued = { input, live: before, group, shot: history.at(-1) };
            if (offline) {
                expect(await page.evaluate(() => navigator.onLine)).toBe(false);
                await checkQueue(page, queued);
            }
            if (inject) ({ page, peer } = await interrupt(page, scenario, peer, input));
            if (offline) {
                await checkQueue(page, queued);
                await context.setOffline(false);
                expect(await page.evaluate(() => navigator.onLine)).toBe(true);
            }
            const live = await read(page);
            expect(live).toMatchObject({
                activeRoundId: id, currentRoundCourseName: course, currentRoundTee: tee,
                currentRoundHoles: 9, currentRoundStartHole: round.start, currentHole: hole,
            });
            expect(cards(live.liveRoundGroups), 'local cards after recovery').toEqual(group);
            expect(shots(live.currentHoleShots), 'local shots after recovery').toEqual(chain);
            await checkQueue(page);
            if (action === 'shot') {
                await expect.poll(async () => shots(await findDocs('shots', 'uid', uids[0])),
                    { message: 'shots in Firestore emulator' }).toEqual(history);
            }
            if (peer && inject) {
                await expect(peer.locator('#oc-group-scores .oc-score-value')).toHaveText(group.map(p => String(p.scores[hole] || 0)));
            }
            if (action !== 'save') {
                await expect(page.locator('#oc-play-map canvas')).toHaveAttribute('data-hole', String(hole + 18));
                await expect(page.locator('#oc-group-scores .oc-score-value')).toHaveText(group.map(p => String(p.scores[hole] || 0)));
            } else {
                const backups = await page.evaluate(() => Object.keys(localStorage)
                    .filter(k => k.startsWith('round_backup_')).map(k => JSON.parse(localStorage[k])));
                if (quota) expect(backups).toEqual([]);
                else {
                    expect(backups).toMatchObject([{ roundId: id, course, synced: !offline }]);
                    expect(cards(backups[0].players)).toEqual(group);
                }
                for (const p of group) {
                    await expect.poll(() => findDocs('whs_rounds', 'uid', p.uid))
                        .toMatchObject([{ _id: `${id}_${p.uid}`, uid: p.uid, ...savedCard(p) }]);
                }
                expect(shots(await findDocs('shots', 'uid', uids[0]))).toEqual(history);
            }
            if (inject) interrupted++;
        });
        console.log(`${info.title} passed ${log.length} events, ${interrupted} interruptions`);
    });
}
