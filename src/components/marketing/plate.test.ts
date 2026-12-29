import { describe, expect, it } from 'vitest';
import { sampleBracketDxf } from '@/lib/sample-dxf';
import { PLATE, cutPaths, cutStateAt, pathWindows } from './plate';

describe('hero plate', () => {
    it('matches the sample DXF that the home page uploads', () => {
        const lines = sampleBracketDxf().split('\n');
        const circles: { x: number; y: number; r: number }[] = [];
        lines.forEach((l, i) => {
            if (l !== 'AcDbCircle') return;
            const v = (offset: number) => Number(lines[i + offset]);
            circles.push({ x: v(2), y: v(4), r: v(8) });
        });
        expect(circles).toEqual(PLATE.holes.map((h) => ({ ...h })));
        expect(sampleBracketDxf()).toContain(`10\n${PLATE.widthMm}.0\n20\n${PLATE.heightMm}.0`);
    });

    it('closes every path and cuts the outline last', () => {
        const paths = cutPaths();
        expect(paths).toHaveLength(PLATE.holes.length + 1);
        for (const p of paths) {
            expect(p[p.length - 1][0]).toBeCloseTo(p[0][0]);
            expect(p[p.length - 1][1]).toBeCloseTo(p[0][1]);
        }
        expect(paths[paths.length - 1][0]).toEqual([-60, -40]);
    });

    it('moves through the paths in order and finishes on the outline', () => {
        const windows = pathWindows(cutPaths());
        expect(cutStateAt(0, windows)).toEqual({ path: 0, progress: 0 });
        expect(cutStateAt(1, windows)).toEqual({ path: windows.length - 1, progress: 1 });
        const order = Array.from({ length: 101 }, (_, i) => cutStateAt(i / 100, windows).path);
        expect([...order].sort((a, b) => a - b)).toEqual(order);
    });
});
