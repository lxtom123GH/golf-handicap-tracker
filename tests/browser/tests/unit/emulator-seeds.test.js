// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { seedHandicapByEmail, seedStrategyPeriodsByEmail } from '../../../e2e/helpers/emulator.js';

const email = 'golfer@example.test';
const user = { document: { name: 'projects/demo-test/databases/(default)/documents/users/golfer' } };
const request = vi.fn();
beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', request.mockReset());
});
afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

it('waits for signup to sync and seeds a scratch index on the profile only', async () => {
    request.mockResolvedValueOnce(Response.json([]))
        .mockResolvedValueOnce(Response.json([user]))
        .mockResolvedValueOnce(Response.json({}));
    const pending = seedHandicapByEmail(email, 0);
    await vi.runAllTimersAsync();
    await pending;
    expect(request).toHaveBeenCalledTimes(3);
    const [url, options] = request.mock.calls[2];
    expect(url).toMatch(/\/profiles\/golfer\?updateMask.fieldPaths=handicapIndex$/);
    expect(JSON.parse(options.body)).toEqual({ fields: { handicapIndex: { doubleValue: 0 } } });
});

it('preserves strategy period order and encodes an open end as null', async () => {
    request.mockResolvedValueOnce(Response.json([{ readTime: '2026-10-04T00:00:00Z' }, user]))
        .mockResolvedValueOnce(Response.json({}));
    await seedStrategyPeriodsByEmail(email, [
        { name: 'First', start: '2025-01-01', end: '2025-12-31' },
        { name: 'Current', start: '2026-01-01' },
    ]);
    const [url, options] = request.mock.calls[1];
    expect(url).toMatch(/\/users\/golfer\?updateMask.fieldPaths=strategyPeriods$/);
    const { values } = JSON.parse(options.body).fields.strategyPeriods.arrayValue;
    expect(values.map(v => v.mapValue.fields)).toEqual([
        { name: { stringValue: 'First' }, start: { stringValue: '2025-01-01' }, end: { stringValue: '2025-12-31' } },
        { name: { stringValue: 'Current' }, start: { stringValue: '2026-01-01' }, end: { nullValue: null } },
    ]);
});

it('stops retrying a missing strategy owner without patching a user', async () => {
    request.mockImplementation(async () => Response.json([]));
    const failed = expect(seedStrategyPeriodsByEmail(email, [])).rejects.toThrow(/No Firestore user/);
    await vi.runAllTimersAsync();
    await failed;
    expect(request.mock.calls.every(([, options]) => options.method === 'POST')).toBe(true);
});

it('surfaces a failed profile write without repeating it', async () => {
    request.mockResolvedValueOnce(Response.json([user]))
        .mockResolvedValueOnce(new Response('unavailable', { status: 503 }));
    await expect(seedHandicapByEmail(email, 18)).rejects.toThrow(/Handicap Index: 503/);
    expect(request).toHaveBeenCalledTimes(2);
});
