'use client';

import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { PLATE, cutPaths, cutStateAt, pathWindows, type PlateFinish, type Point } from './plate';

const S = 0.1; // mm to scene units
const T = PLATE.thicknessMm * S;
const CUT_SECONDS = 4.2;
const LIFT_SECONDS = 1.5;
const TOTAL = CUT_SECONDS + LIFT_SECONDS;
const SHEET = { w: 17.2, h: 12.4 };
const SHEET_COLOR = '#c9ced3';
const PATHS = cutPaths();
const WINDOWS = pathWindows(PATHS);

/** Drag offset in radians, shared with the pointer and keyboard handlers outside the canvas. */
export type Turn = { yaw: number; pitch: number };

const ease = (x: number) => 1 - Math.pow(1 - x, 3);

function circlePath(r: number, x = 0, y = 0) {
    const p = new THREE.Path();
    p.absarc(x * S, y * S, r * S, 0, Math.PI * 2, true);
    return p;
}

function extrude(shape: THREE.Shape, bevel = 0) {
    const g = new THREE.ExtrudeGeometry(shape, {
        depth: T - bevel * 2,
        curveSegments: 48,
        bevelEnabled: bevel > 0,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelOffset: -bevel,
        bevelSegments: 2,
    });
    g.translate(0, 0, bevel - T / 2);
    return g;
}

function rect(w: number, h: number) {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, -h / 2);
    s.lineTo(w / 2, -h / 2);
    s.lineTo(w / 2, h / 2);
    s.lineTo(-w / 2, h / 2);
    s.closePath();
    return s;
}

/** Flat ribbon along a path: six indices per segment, so the draw range can grow with the cut. */
function kerf(points: readonly Point[]) {
    const half = 0.055;
    const position: number[] = [];
    const index: number[] = [];
    for (let i = 1; i < points.length; i++) {
        const [ax, ay] = points[i - 1];
        const [bx, by] = points[i];
        const len = Math.hypot(bx - ax, by - ay);
        const nx = (-(by - ay) / len) * half;
        const ny = ((bx - ax) / len) * half;
        const n = position.length / 3;
        position.push(ax * S + nx, ay * S + ny, 0, ax * S - nx, ay * S - ny, 0, bx * S - nx, by * S - ny, 0, bx * S + nx, by * S + ny, 0);
        index.push(n, n + 1, n + 2, n, n + 2, n + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setIndex(index);
    return g;
}

function buildGeometry() {
    const w = PLATE.widthMm * S;
    const h = PLATE.heightMm * S;
    const plate = rect(w, h);
    for (const { x, y, r } of PLATE.holes) plate.holes.push(circlePath(r, x - PLATE.widthMm / 2, y - PLATE.heightMm / 2));
    const sheet = rect(SHEET.w, SHEET.h);
    sheet.holes.push(new THREE.Path(rect(w, h).getPoints().reverse()));
    return {
        plate: extrude(plate, 0.025),
        blank: extrude(rect(SHEET.w, SHEET.h)),
        sheet: extrude(sheet),
        kerfs: PATHS.map(kerf),
        slugs: PLATE.holes.map(({ x, y, r }) => {
            const s = new THREE.Shape();
            s.absarc(0, 0, r * S, 0, Math.PI * 2, false);
            return { geometry: extrude(s), x: (x - PLATE.widthMm / 2) * S, y: (y - PLATE.heightMm / 2) * S };
        }),
    };
}

/** Soft studio reflections generated in the browser, so bare metal reads as metal with no download. */
function Reflections() {
    const gl = useThree((s) => s.gl);
    const scene = useThree((s) => s.scene);
    const invalidate = useThree((s) => s.invalidate);
    useEffect(() => {
        const pmrem = new THREE.PMREMGenerator(gl);
        const room = new RoomEnvironment();
        const target = pmrem.fromScene(room, 0.04);
        scene.environment = target.texture;
        scene.environmentIntensity = 0.7;
        invalidate();
        return () => {
            scene.environment = null;
            target.dispose();
            room.dispose();
            pmrem.dispose();
        };
    }, [gl, scene, invalidate]);
    return null;
}

/** Pulls the camera back on narrow canvases so the whole sheet stays in frame. */
function FitCamera() {
    const camera = useThree((s) => s.camera);
    const size = useThree((s) => s.size);
    const invalidate = useThree((s) => s.invalidate);
    useEffect(() => {
        const aspect = size.width / Math.max(size.height, 1);
        const d = 23.5 * Math.max(1, 1.28 / aspect);
        camera.position.set(0, d * 0.78, d * 0.72);
        camera.lookAt(0, 1.7, 0);
        camera.updateProjectionMatrix();
        invalidate();
    }, [camera, size, invalidate]);
    return null;
}

function Machine({ finish, still, active, turn, onDone }: { finish: PlateFinish; still: boolean; active: boolean; turn: RefObject<Turn>; onDone: () => void }) {
    const geometry = useMemo(buildGeometry, []);
    const invalidate = useThree((s) => s.invalidate);
    const time = useRef(still ? TOTAL : 0);
    const announced = useRef(false);
    const plate = useRef<THREE.Group>(null);
    const material = useRef<THREE.MeshStandardMaterial>(null);
    const head = useRef<THREE.Group>(null);
    const slugs = useRef<THREE.Group>(null);
    const blank = useRef<THREE.Mesh>(null);
    const cutParts = useRef<THREE.Group>(null);
    const kerfs = useRef<THREE.Group>(null);
    const shown = useRef<Turn>({ yaw: 0, pitch: 0 });
    const target = useMemo(() => new THREE.Color(finish.hex), [finish.hex]);

    useEffect(() => {
        if (active) invalidate();
    }, [active, finish, invalidate]);

    useEffect(
        () => () => {
            geometry.plate.dispose();
            geometry.sheet.dispose();
            geometry.blank.dispose();
            geometry.kerfs.forEach((k) => k.dispose());
            geometry.slugs.forEach((s) => s.geometry.dispose());
        },
        [geometry],
    );

    useFrame(({ scene }, rawDelta) => {
        const delta = Math.min(rawDelta, 0.05);
        if (active && time.current < TOTAL) time.current = Math.min(TOTAL, time.current + delta);
        const cut = Math.min(1, time.current / CUT_SECONDS);
        const lift = ease(Math.max(0, (time.current - CUT_SECONDS) / LIFT_SECONDS));
        const cutting = cut < 1;
        const { path, progress } = cutStateAt(cut, WINDOWS);

        // One solid sheet until the outline closes, so no seam shows ahead of the laser.
        if (blank.current) blank.current.visible = cutting;
        if (cutParts.current) cutParts.current.visible = !cutting;
        kerfs.current?.children.forEach((k, i) => {
            const share = i < path ? 1 : i === path ? progress : 0;
            (k as THREE.Mesh<THREE.BufferGeometry>).geometry.setDrawRange(0, Math.floor(share * (PATHS[i].length - 1)) * 6);
        });
        if (kerfs.current) kerfs.current.visible = cutting;

        if (head.current) {
            const p = PATHS[path];
            const at = progress * (p.length - 1);
            const i = Math.min(Math.floor(at), p.length - 2);
            const f = at - i;
            head.current.position.x = (p[i][0] + (p[i + 1][0] - p[i][0]) * f) * S;
            head.current.position.z = -(p[i][1] + (p[i + 1][1] - p[i][1]) * f) * S;
            head.current.position.y = T / 2 + (cutting ? 0 : lift * 9);
            head.current.visible = lift < 0.6;
            const beam = head.current.getObjectByName('beam');
            if (beam) beam.visible = cutting;
        }

        const k = 1 - Math.exp(-delta * 12);
        shown.current.yaw += (turn.current.yaw - shown.current.yaw) * k;
        shown.current.pitch += (turn.current.pitch - shown.current.pitch) * k;
        if (plate.current) {
            const pitch = 0.5 + shown.current.pitch;
            // 7.3 is the plate's corner radius: at any turn the low corner clears the sheet.
            plate.current.position.y = lift * (0.5 + 7.3 * Math.abs(Math.sin(pitch)));
            plate.current.rotation.set(lift * pitch, (-0.42 + shown.current.yaw) * lift, 0);
        }
        slugs.current?.children.forEach((s) => {
            s.position.y = -lift * 0.62;
        });

        // The finish goes on after the part leaves the sheet, as it does in the shop.
        let settling = false;
        if (material.current) {
            const m = material.current;
            const on = lift > 0.55;
            const f = still ? 1 : 1 - Math.exp(-delta * 6);
            if (on) {
                m.color.lerp(target, f);
                m.metalness += (finish.metalness - m.metalness) * f;
                m.roughness += (finish.roughness - m.roughness) * f;
                // Paint scatters the room light that metal reflects, so it needs less to match its swatch.
                // Scene-wide reflections ignore envMapIntensity, so the plate holds the map itself.
                if (m.envMap !== scene.environment) {
                    m.envMap = scene.environment;
                    m.needsUpdate = true;
                }
                m.envMapIntensity = 0.7 * (0.2 + 0.8 * m.metalness);
                settling = Math.abs(m.color.r - target.r) + Math.abs(m.color.g - target.g) + Math.abs(m.color.b - target.b) > 0.004;
            }
        }
        const turning = Math.abs(turn.current.yaw - shown.current.yaw) + Math.abs(turn.current.pitch - shown.current.pitch) > 0.001;
        if (time.current >= TOTAL && !announced.current) {
            announced.current = true;
            onDone();
        }
        if (active && (time.current < TOTAL || settling || turning)) invalidate();
    });

    return (
        <>
            {/* Machine bed slats */}
            {Array.from({ length: 13 }, (_, i) => (
                <mesh key={i} position={[(i - 6) * 1.42, -1.05, 0]}>
                    <boxGeometry args={[0.1, 0.7, 13.4]} />
                    <meshStandardMaterial color="#3b4140" metalness={0.6} roughness={0.6} />
                </mesh>
            ))}
            <mesh ref={blank} geometry={geometry.blank} rotation={[-Math.PI / 2, 0, 0]} visible={!still}>
                <meshStandardMaterial color={SHEET_COLOR} metalness={1} roughness={0.42} />
            </mesh>
            <group ref={kerfs} rotation={[-Math.PI / 2, 0, 0]} position={[0, T / 2 + 0.02, 0]}>
                {geometry.kerfs.map((k, i) => (
                    <mesh key={i} geometry={k}>
                        <meshBasicMaterial color="#13813c" toneMapped={false} side={THREE.DoubleSide} />
                    </mesh>
                ))}
            </group>
            <group ref={cutParts} visible={still}>
            <group rotation={[-Math.PI / 2, 0, 0]}>
                <mesh geometry={geometry.sheet}>
                    <meshStandardMaterial color={SHEET_COLOR} metalness={1} roughness={0.42} />
                </mesh>
            </group>
            <group ref={slugs}>
                {geometry.slugs.map((s, i) => (
                    <group key={i} position={[s.x, 0, -s.y]}>
                        <mesh geometry={s.geometry} rotation={[-Math.PI / 2, 0, 0]}>
                            <meshStandardMaterial color={SHEET_COLOR} metalness={1} roughness={0.42} />
                        </mesh>
                    </group>
                ))}
            </group>
            <group ref={plate}>
                <mesh geometry={geometry.plate} rotation={[-Math.PI / 2, 0, 0]}>
                    <meshStandardMaterial ref={material} color={SHEET_COLOR} metalness={1} roughness={0.42} />
                </mesh>
            </group>
            </group>
            <group ref={head} visible={!still}>
                <mesh position={[0, 0.75, 0]} rotation={[Math.PI, 0, 0]}>
                    <coneGeometry args={[0.42, 0.9, 32]} />
                    <meshStandardMaterial color="#d8a657" metalness={1} roughness={0.3} />
                </mesh>
                <mesh position={[0, 2.2, 0]}>
                    <cylinderGeometry args={[0.55, 0.42, 2, 32]} />
                    <meshStandardMaterial color="#2a2f2e" metalness={0.7} roughness={0.4} />
                </mesh>
                <group name="beam">
                    <mesh position={[0, 0.05, 0]}>
                        <sphereGeometry args={[0.13, 16, 16]} />
                        <meshBasicMaterial color="#f2fff6" toneMapped={false} />
                    </mesh>
                    <pointLight position={[0, 0.5, 0]} color="#8dffb4" intensity={14} distance={6} />
                </group>
            </group>
        </>
    );
}

/** The sample plate being laser cut from sheet, lifted out and finished. Draws only while something moves. */
export default function CutScene(props: { finish: PlateFinish; still: boolean; active: boolean; turn: RefObject<Turn>; nudge: RefObject<(() => void) | null>; onReady: () => void; onDone: () => void }) {
    const { nudge, onReady, ...machine } = props;
    return (
        <Canvas
            frameloop="demand"
            dpr={[1, 2]}
            camera={{ fov: 36, near: 0.5, far: 100, position: [0, 15, 14] }}
            onCreated={({ invalidate }) => {
                nudge.current = () => invalidate();
                onReady();
            }}
            aria-hidden
        >
            <Reflections />
            <FitCamera />
            <directionalLight position={[6, 14, 8]} intensity={0.9} />
            <Machine {...machine} />
        </Canvas>
    );
}
