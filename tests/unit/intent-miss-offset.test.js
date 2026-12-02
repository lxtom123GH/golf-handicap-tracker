import { describe, it, expect, vi } from 'vitest';
import { renderIntentPanel } from '../../src/modules/intent-render.js';

describe('REPRO: Intent-vs-Execution canvas plots mean finish dot at the tee (0,0) instead of landing area', () => {
    it.each([false, true])('plots the dot at the mean visible landing point (rotated %s)', (rotated) => {
        const arcs = [];
        const strokePts = [];
        const fakeCtx = {
            setTransform: vi.fn(),
            clearRect: vi.fn(),
            fillRect: vi.fn(),
            fillText: vi.fn(),
            beginPath: vi.fn(),
            moveTo: vi.fn((x, y) => strokePts.push([x, y])),
            lineTo: vi.fn((x, y) => strokePts.push([x, y])),
            quadraticCurveTo: vi.fn((_cx, _cy, x, y) => strokePts.push([x, y])),
            bezierCurveTo: vi.fn((_c1x, _c1y, _c2x, _c2y, x, y) => strokePts.push([x, y])),
            stroke: vi.fn(),
            fill: vi.fn(),
            arc: vi.fn((x, y) => arcs.push({ x, y })),
            ellipse: vi.fn(),
            setLineDash: vi.fn(),
            fillStyle: '',
            strokeStyle: '',
            lineWidth: 1,
            lineCap: '',
            lineJoin: '',
            font: '',
            textAlign: '',
        };
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeCtx);

        // 5 shots: intended straight 150m, actual finishes 5m short and 5m right -> finish (5, 145)
        const shots = Array.from({ length: 5 }, (_, i) => ({
            club: '7 Iron',
            lineIntended: [{ x: 0, y: 0 }, { x: 0, y: 75 }, { x: 0, y: 150 }],
            lineActual: [{ x: 0, y: 0 }, { x: 2.5, y: 72.5 }, { x: 5, y: 145 }],
            derived: {
                startLine: 'Straight',
                shape: 'Straight',
                carryM: 145,
                finishOffset: { longM: -5, rightM: 5 },
            },
            timestamp: `2026-10-0${i + 1}T00:00:00Z`,
        }));

        const container = document.createElement('div');
        if (rotated) {
            for (const shot of shots) {
                for (const curve of [shot.lineActual, shot.lineIntended]) {
                    for (const point of curve) [point.x, point.y] = [point.y, -point.x];
                }
                shot.derived.finishOffset = {rightM: -5, longM: -5};
            }
        }
        renderIntentPanel(container, shots);

        expect(arcs).toHaveLength(1);
        const dot = arcs[0];
        const [x, y] = strokePts.at(-1);
        expect(dot.x).toBeCloseTo(x);
        expect(dot.y).toBeCloseTo(y);
    });
});
