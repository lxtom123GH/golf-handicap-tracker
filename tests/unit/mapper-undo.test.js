import { describe, it, expect } from 'vitest';
import { createMapperModel, mapperAdd, mapperClose, mapperDelete, mapperUndo } from '../../src/hole-mapper.js';

describe('REPRO: Hole mapper Undo permanently bricks after deleting the last vertex of a ring', () => {
    it('mapperUndo restores the deleted last vertex instead of returning undo-target-gone and wedging the stack', () => {
        const m = createMapperModel();
        mapperAdd(m, 'green', [0, 0]);
        mapperAdd(m, 'green', [10, 0]);
        mapperAdd(m, 'green', [10, 10]);

        expect(mapperDelete(m, { draft: 'green', index: 2 })).toEqual({ ok: true });
        expect(m.drafts.green.vertices).toHaveLength(2);

        const res = mapperUndo(m);
        expect(res).toEqual({ ok: true });
        expect(m.drafts.green.vertices).toEqual([[0, 0], [10, 0], [10, 10]]);
        expect(mapperUndo(m)).toEqual({ ok: true });
        expect(m.drafts.green.vertices).toHaveLength(2);
    });

    it('restores the final vertex of a closed ring', () => {
        const m = createMapperModel();
        const vertices = [[0, 0], [10, 0], [10, 10]];
        for (const vertex of vertices) mapperAdd(m, 'green', vertex);
        const { feature } = mapperClose(m);
        expect(mapperDelete(m, { feature: feature.id, index: 2 }).ok).toBe(true);
        expect(mapperUndo(m).ok).toBe(true);
        expect(feature.vertices).toEqual(vertices);
    });
});
