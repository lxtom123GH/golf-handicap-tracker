// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { findDocs, patchDocFields, readDoc, writeDocFields } from '../../../e2e/helpers/emulator.js';

const request = vi.fn();
beforeEach(() => vi.stubGlobal('fetch', request.mockReset()));
afterEach(() => vi.unstubAllGlobals());

it('uses the document path for _id even when the stored fields include an old ID', async () => {
    request.mockResolvedValue(Response.json([{ document: {
        name: 'projects/demo-test/databases/(default)/documents/users/current',
        fields: { _id: { stringValue: 'old' }, name: { stringValue: 'Player' } },
    } }]));
    expect(await findDocs('users', 'name', 'Player')).toEqual([{ _id: 'current', name: 'Player' }]);
});

for (const write of [patchDocFields, writeDocFields]) {
    it(`${write.name} skips empty changes instead of sending an unmasked PATCH`, async () => {
        request.mockResolvedValue(Response.json({}));
        await write('users/player', {});
        expect(request).not.toHaveBeenCalled();
    });
}

it('patches the selected role flags without changing other user fields', async () => {
    request.mockResolvedValue(Response.json({}));
    await patchDocFields('users/player', { isCoach: true, isAdmin: false });
    const [url, options] = request.mock.calls[0];
    expect(options.method).toBe('PATCH');
    expect(new URL(url).searchParams.getAll('updateMask.fieldPaths').sort()).toEqual(['isAdmin', 'isCoach']);
    expect(JSON.parse(options.body).fields).toEqual({ isCoach: { booleanValue: true }, isAdmin: { booleanValue: false } });
});

it('queries by the requested field and skips metadata rows without losing nested values', async () => {
    request.mockResolvedValue(Response.json([
        { readTime: '2026-10-04T00:00:00Z' },
        { document: { name: 'documents/shots/a', fields: {
            points: { arrayValue: { values: [{ mapValue: { fields: {
                x: { integerValue: '0' }, y: { doubleValue: -1.5 }, adjusted: { booleanValue: false },
            } } }] } },
        } } },
        { document: { name: 'documents/shots/b', fields: { points: { arrayValue: {} } } } },
    ]));
    expect(await findDocs('shots', 'roundId', 'nine')).toEqual([
        { _id: 'a', points: [{ x: 0, y: -1.5, adjusted: false }] }, { _id: 'b', points: [] },
    ]);
    const [url, options] = request.mock.calls[0];
    expect(url).toMatch(/\/documents:runQuery$/);
    expect(JSON.parse(options.body).structuredQuery).toEqual({
        from: [{ collectionId: 'shots' }],
        where: { fieldFilter: { field: { fieldPath: 'roundId' }, op: 'EQUAL', value: { stringValue: 'nine' } } },
    });
});

it('encodes nested round data and masks only the supplied top-level fields', async () => {
    request.mockResolvedValue(Response.json({}));
    const date = new Date('2026-10-04T00:00:00Z');
    await writeDocFields('whs_rounds/nine', {
        date, holes: [{ score: 0, note: null }], notCounting: false, course: 'Synthetic Nine',
    });
    const [url, options] = request.mock.calls[0];
    expect(options.method).toBe('PATCH');
    expect(new URL(url).pathname).toMatch(/\/documents\/whs_rounds\/nine$/);
    expect(new URL(url).searchParams.getAll('updateMask.fieldPaths').sort())
        .toEqual(['course', 'date', 'holes', 'notCounting']);
    expect(JSON.parse(options.body).fields).toEqual({
        date: { timestampValue: date.toISOString() },
        holes: { arrayValue: { values: [{ mapValue: { fields: {
            score: { doubleValue: 0 }, note: { nullValue: null },
        } } }] } },
        notCounting: { booleanValue: false }, course: { stringValue: 'Synthetic Nine' },
    });
});

it('reads empty maps, nulls and timestamps without confusing them with missing documents', async () => {
    request.mockResolvedValueOnce(Response.json({ fields: {
        history: { mapValue: {} }, end: { nullValue: null }, date: { timestampValue: '2026-10-04T00:00:00Z' },
    } })).mockResolvedValueOnce(new Response(null, { status: 404 }))
        .mockResolvedValueOnce(new Response('unavailable', { status: 503 }));
    expect(await readDoc('profiles/a')).toEqual({ history: {}, end: null, date: '2026-10-04T00:00:00Z' });
    expect(await readDoc('profiles/b')).toBeNull();
    await expect(readDoc('profiles/c')).rejects.toThrow(/profiles\/c: 503/);
});

it('reports a query failure instead of passing a check for zero saved shots', async () => {
    request.mockResolvedValue(new Response('unavailable', { status: 503 }));
    await expect(findDocs('shots', 'roundId', 'nine')).rejects.toThrow(/shots\.roundId failed: 503/);
});
