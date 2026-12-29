/**
 * The home page's sample part, in millimetres: the same 120 x 80 mm mounting plate that
 * `sampleBracketDxf()` writes (4 x Ø6.5 corner holes, Ø30 centre cutout), so the hero shows
 * exactly the part the "Quote our sample bracket" button uploads.
 */
export const PLATE = {
    widthMm: 120,
    heightMm: 80,
    /** 6061 aluminum, 0.090". */
    thicknessMm: 2.29,
    holes: [
        { x: 12, y: 12, r: 3.25 },
        { x: 108, y: 12, r: 3.25 },
        { x: 108, y: 68, r: 3.25 },
        { x: 12, y: 68, r: 3.25 },
        { x: 60, y: 40, r: 15 },
    ],
} as const;

export type PlateFinish = {
    slug: string;
    label: string;
    hex: string;
    metalness: number;
    roughness: number;
};

/** Finishes from the catalog seed that suit 6061 aluminum; slugs match `services.slug`. */
export const PLATE_FINISHES: readonly PlateFinish[] = [
    { slug: 'bare', label: 'Bare aluminum', hex: '#c9ced3', metalness: 1, roughness: 0.34 },
    { slug: 'anodize-type2-black', label: 'Black anodize', hex: '#1b1c1e', metalness: 0.75, roughness: 0.42 },
    { slug: 'powder-coat-signal-red', label: 'Red powder coat', hex: '#9b2423', metalness: 0, roughness: 0.5 },
    { slug: 'powder-coat-signal-blue', label: 'Blue powder coat', hex: '#1e3c74', metalness: 0, roughness: 0.5 },
    { slug: 'powder-coat-gloss-white', label: 'White powder coat', hex: '#f4f4f0', metalness: 0, roughness: 0.28 },
];

export type Point = readonly [number, number];

/**
 * Cut order a laser would use: small holes, the centre cutout, then the outline last so the part
 * stays held by the sheet until the end. Points are centred on the plate, in mm, and closed.
 */
export function cutPaths(segments = 48): Point[][] {
    const cx = PLATE.widthMm / 2;
    const cy = PLATE.heightMm / 2;
    const holes = PLATE.holes.map(({ x, y, r }) =>
        Array.from({ length: segments + 1 }, (_, i): Point => {
            const a = (i / segments) * Math.PI * 2;
            return [x - cx + Math.cos(a) * r, y - cy + Math.sin(a) * r];
        }),
    );
    const corners: Point[] = [[-cx, -cy], [cx, -cy], [cx, cy], [-cx, cy], [-cx, -cy]];
    const outline: Point[] = [corners[0]];
    for (let i = 1; i < corners.length; i++) {
        const [ax, ay] = corners[i - 1];
        const [bx, by] = corners[i];
        for (let s = 1; s <= 24; s++) outline.push([ax + ((bx - ax) * s) / 24, ay + ((by - ay) * s) / 24]);
    }
    return [...holes, outline];
}

/** Share of the cutting time each path gets. Moves between paths are not drawn. */
export function pathWindows(paths: readonly Point[][]): { start: number; end: number }[] {
    const lengths = paths.map((p) => p.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - p[i][0], y - p[i][1]), 0));
    // Small holes would flash past at a constant feed; a floor keeps each one readable.
    const weights = lengths.map((l) => Math.max(l, 45));
    const total = weights.reduce((a, b) => a + b, 0);
    let at = 0;
    return weights.map((w) => {
        const start = at / total;
        at += w;
        return { start, end: at / total };
    });
}

export type CutState = { path: number; progress: number };

/** Which path the head is on at `t` (0..1) and how far along it is. */
export function cutStateAt(t: number, windows: readonly { start: number; end: number }[]): CutState {
    const clamped = Math.min(Math.max(t, 0), 1);
    const found = windows.findIndex((w) => clamped < w.end);
    const path = found === -1 ? windows.length - 1 : found;
    const { start, end } = windows[path];
    return { path, progress: Math.min(1, (clamped - start) / (end - start)) };
}
