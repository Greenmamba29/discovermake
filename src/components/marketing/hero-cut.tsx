'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from 'react';
import { RotateCcw } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Turn } from './cut-scene';
import { HeroPart } from './hero-part';
import { PLATE_FINISHES } from './plate';

const CutScene = dynamic(() => import('./cut-scene'), { ssr: false });

const REDUCED = '(prefers-reduced-motion: reduce)';
const subscribeReduced = (cb: () => void) => {
    const q = window.matchMedia(REDUCED);
    q.addEventListener('change', cb);
    return () => q.removeEventListener('change', cb);
};

let webgl: boolean | null = null;
function hasWebgl(): boolean {
    if (webgl === null) {
        try {
            const gl = document.createElement('canvas').getContext('webgl2');
            webgl = Boolean(gl);
            gl?.getExtension('WEBGL_lose_context')?.loseContext();
        } catch {
            webgl = false;
        }
    }
    return webgl;
}
const never = () => () => {};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Home hero: the sample plate is laser cut from sheet, lifts out, and takes the finish you pick.
 * The flat drawing (`HeroPart`) renders on the server and stays when WebGL is missing. With reduced
 * motion the finished part is shown straight away. Sideways drags turn the part; vertical swipes
 * still scroll the page.
 */
export function HeroCut() {
    const supported = useSyncExternalStore(never, hasWebgl, () => false);
    const still = useSyncExternalStore(subscribeReduced, () => window.matchMedia(REDUCED).matches, () => false);
    const [finish, setFinish] = useState(PLATE_FINISHES[0]);
    const [run, setRun] = useState(0);
    const [ready, setReady] = useState(false);
    const [done, setDone] = useState(false);
    const [near, setNear] = useState(false);
    const [active, setActive] = useState(false);
    const stage = useRef<HTMLDivElement>(null);
    const turn = useRef<Turn>({ yaw: 0, pitch: 0 });
    const nudge = useRef<(() => void) | null>(null);
    const drag = useRef<{ x: number; y: number } | null>(null);

    useEffect(() => {
        const el = stage.current;
        if (!el || typeof IntersectionObserver === 'undefined') return;
        const io = new IntersectionObserver(
            ([e]) => {
                setActive(e.isIntersecting);
                if (e.isIntersecting) setNear(true);
            },
            { threshold: 0.15 },
        );
        io.observe(el);
        return () => io.disconnect();
    }, []);

    const rotate = (dx: number, dy: number) => {
        turn.current = { yaw: clamp(turn.current.yaw + dx, -2.6, 2.6), pitch: clamp(turn.current.pitch + dy, -0.9, 0.25) };
        nudge.current?.();
    };
    const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
        drag.current = { x: e.clientX, y: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
        if (!drag.current) return;
        rotate((e.clientX - drag.current.x) * 0.01, (e.clientY - drag.current.y) * 0.006);
        drag.current = { x: e.clientX, y: e.clientY };
    };
    const endDrag = () => {
        drag.current = null;
    };
    const onKeyDown = (e: KeyboardEvent) => {
        const step: Record<string, [number, number]> = { ArrowLeft: [-0.2, 0], ArrowRight: [0.2, 0], ArrowUp: [0, -0.15], ArrowDown: [0, 0.15] };
        const s = step[e.key];
        if (!s) return;
        e.preventDefault();
        rotate(...s);
    };

    const replay = () => {
        turn.current = { yaw: 0, pitch: 0 };
        setDone(false);
        setRun((r) => r + 1);
    };

    const show3d = supported && near;
    return (
        <figure data-testid="hero-cut">
            <div ref={stage} className="relative aspect-[4/3] overflow-hidden rounded-3xl bg-graphite-900">
                <div className={cn('absolute inset-0 flex items-center bg-paper-raised p-4 transition-opacity duration-500 sm:p-6', show3d && ready && 'opacity-0')} aria-hidden={show3d && ready}>
                    <div className="w-full">
                        <HeroPart />
                    </div>
                </div>
                {show3d && (
                    <div
                        role="group"
                        aria-label="Sample mounting plate in 3D. Use the arrow keys to turn it."
                        tabIndex={0}
                        className="absolute inset-0 cursor-grab touch-pan-y select-none active:cursor-grabbing"
                        onPointerDown={onPointerDown}
                        onPointerMove={onPointerMove}
                        onPointerUp={endDrag}
                        onPointerCancel={endDrag}
                        onKeyDown={onKeyDown}
                    >
                        <CutScene key={run} finish={finish} still={still} active={active} turn={turn} nudge={nudge} onReady={() => setReady(true)} onDone={() => setDone(true)} />
                    </div>
                )}
                {show3d && done && !still && (
                    <button
                        type="button"
                        onClick={replay}
                        className="absolute right-3 top-3 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-graphite-800 px-3 text-sm font-medium text-fg ring-1 ring-graphite-600 hover:bg-graphite-700"
                    >
                        <RotateCcw className="h-4 w-4" aria-hidden />
                        Cut it again
                    </button>
                )}
            </div>
            {show3d && (
                <fieldset className="mt-3">
                    <legend className="sr-only">Finish on the sample plate</legend>
                    <div className="flex items-center gap-1">
                        {PLATE_FINISHES.map((f) => (
                            <label key={f.slug} className="relative flex h-11 w-11 cursor-pointer items-center justify-center rounded-full has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[#1d6b3a]">
                                <input type="radio" name="hero-finish" value={f.slug} checked={finish.slug === f.slug} onChange={() => setFinish(f)} className="sr-only" aria-label={f.label} />
                                <span className={cn('h-7 w-7 rounded-full ring-1 ring-black/20', finish.slug === f.slug && 'outline outline-2 outline-offset-2 outline-ink')} style={{ background: f.hex }} aria-hidden />
                            </label>
                        ))}
                        <span className="ml-2 text-sm font-medium text-ink" aria-live="polite">
                            {finish.label}
                        </span>
                    </div>
                </fieldset>
            )}
            <figcaption className="mt-2 text-sm text-ink-muted">Our sample mounting plate: 120 × 80 mm, 6061 aluminum, 0.090 in thick.</figcaption>
        </figure>
    );
}
