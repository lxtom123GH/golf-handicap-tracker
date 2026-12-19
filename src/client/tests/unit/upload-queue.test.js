import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CLOUD_CAPS, createCloudUploader } from '../../../diagnostics/cloud-upload.js';

vi.mock('../../../diagnostics/recorder.js', () => ({ fr: vi.fn() }));

beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
});
afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
});

function setup() {
    const listeners = new Set();
    const rec = {
        owner: () => 'owner',
        onCommitted(fn) {
            listeners.add(fn);
            return () => listeners.delete(fn);
        },
        storedKeys: async () => [],
        getBatch: vi.fn(async seq => ({
            sid: 'round', seq, acct: 'owner', t: Date.now(), build: 'test',
            events: [{ k: 'hole', hole: 1, t: Date.now() }],
        })),
    };
    const commit = seq => listeners.forEach(fn => fn({ key: seq }));
    const writeChunk = vi.fn(async () => {});
    const getConfig = vi.fn(async () => ({ enabled: true, uid: 'player' }));
    const up = createCloudUploader({
        rec, writeChunk, online: () => true, isolation: () => 'confirmed',
        getConfig,
    });
    return { up, commit, writeChunk, rec, listeners, getConfig };
}

it.each(['config', 'backlog'])('stays stopped if the %s read finishes after stop', async phase => {
    const { up, rec, getConfig, listeners } = setup();
    const read = Promise.withResolvers();
    const load = vi.fn(() => read.promise);
    if (phase === 'config') getConfig.mockImplementationOnce(load);
    else rec.storedKeys = load;
    const starting = up.start('player');
    await vi.advanceTimersByTimeAsync(0);
    expect(load).toHaveBeenCalledOnce();
    up.stop('signed-out');
    read.resolve(phase === 'config' ? { enabled: true, uid: 'player' } : []);
    await starting;
    expect(up.status()).toMatchObject({ state: 'off', reason: 'signed-out' });
    expect(vi.getTimerCount()).toBe(0);
    expect(listeners.size).toBe(0);
});

it('does not report an active upload when stopped during a config refresh', async () => {
    const { up, getConfig } = setup();
    await up.start('player');
    vi.setSystemTime(Date.now() + CLOUD_CAPS.CONFIG_TTL_MS);
    const read = Promise.withResolvers();
    getConfig.mockReturnValueOnce(read.promise);
    const pending = up.tick();
    expect(getConfig).toHaveBeenCalledTimes(2);
    up.stop('signed-out');
    read.resolve({ enabled: true, uid: 'player' });
    await pending;
    expect(up.status()).toMatchObject({ state: 'off', reason: 'signed-out' });
});

it('keeps the next batch when an in-flight write is evicted from a full queue', async () => {
    const { up, commit, writeChunk } = setup();
    await up.start('player');
    for (let i = 0; i < CLOUD_CAPS.PENDING_MAX; i++) commit(i);
    const ack = Promise.withResolvers();
    writeChunk.mockImplementationOnce(() => {
        commit(CLOUD_CAPS.PENDING_MAX);
        return ack.promise;
    });
    const first = up.tick();
    await vi.advanceTimersByTimeAsync(0);
    await up.tick();
    expect(writeChunk).toHaveBeenCalledTimes(1);
    ack.resolve();
    await first;
    await up.tick();
    expect(writeChunk.mock.calls.map(([, id]) => id)).toEqual(['round_0', 'round_1']);
});

it('skips a missing batch without losing its neighbour if the queue fills during the read', async () => {
    const { up, commit, rec, writeChunk } = setup();
    await up.start('player');
    for (let i = 0; i < CLOUD_CAPS.PENDING_MAX; i++) commit(i);
    rec.getBatch.mockImplementationOnce(async () => {
        commit(CLOUD_CAPS.PENDING_MAX);
        return null;
    });
    await up.tick();
    expect(writeChunk.mock.calls.map(([, id]) => id)).toEqual(['round_1']);
});

it('stops listening and cancels a pending read before it can start a write', async () => {
    const { up, commit, rec, writeChunk, listeners } = setup();
    await up.start('player');
    commit(1);
    const read = Promise.withResolvers();
    rec.getBatch.mockReturnValueOnce(read.promise);
    const pending = up.tick();
    await vi.advanceTimersByTimeAsync(0);
    expect(rec.getBatch).toHaveBeenCalledWith(1);
    up.stop('signed-out');
    read.resolve({ sid: 'round', seq: 1, acct: 'owner', t: Date.now(), events: [] });
    await pending;
    expect(writeChunk).not.toHaveBeenCalled();
    expect(listeners.size).toBe(0);
    expect(up.status()).toMatchObject({ state: 'off', reason: 'signed-out', pending: 0 });
    expect(vi.getTimerCount()).toBe(0);
});
