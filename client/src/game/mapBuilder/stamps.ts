/**
 * Map Builder stamps: ready-made props, rooms and buildings.
 *
 * Pure data and geometry (no PlanarAlly imports) so it can be unit tested.
 * Coordinates are in cells. Edge keys follow outline.ts: "x,y,h" = top edge of cell (x,y), "x,y,v" = left edge.
 * The prop images are original art in server/static/img/stamps (SVG sources in its src/ folder).
 */

import type { FloorStyle } from "./textures";

export interface PropDef {
    id: string;
    /** Footprint in cells, before rotation */
    w: number;
    h: number;
    /** Blocks movement by default (trees, rocks, barrels...) */
    blocks: boolean;
}

export const PROPS: PropDef[] = [
    { id: "table", w: 2, h: 1, blocks: false },
    { id: "round-table", w: 2, h: 2, blocks: false },
    { id: "chair", w: 1, h: 1, blocks: false },
    { id: "bed", w: 1, h: 2, blocks: false },
    { id: "bookshelf", w: 2, h: 1, blocks: true },
    { id: "chest", w: 1, h: 1, blocks: false },
    { id: "barrel", w: 1, h: 1, blocks: true },
    { id: "crate", w: 1, h: 1, blocks: true },
    { id: "stairs", w: 1, h: 2, blocks: false },
    { id: "campfire", w: 1, h: 1, blocks: false },
    { id: "tree", w: 2, h: 2, blocks: true },
    { id: "rock", w: 1, h: 1, blocks: true },
];

export function getProp(id: string): PropDef | undefined {
    return PROPS.find((p) => p.id === id);
}

export interface EdgeOverride {
    kind: "wall" | "door" | "window";
    locked?: boolean;
    dc?: number;
}

export interface PrefabProp {
    /** Built-in prop id (ignored when `asset` is set) */
    prop: string;
    x: number;
    y: number;
    /** Quarter turns clockwise */
    rot: number;
    /** Any image (copied props, saved templates): its asset and unrotated footprint */
    asset?: { assetId: number; fileHash: string; w: number; h: number; blocks: boolean };
}

/** Unrotated footprint of a prefab prop. */
export function prefabPropSize(p: PrefabProp): [number, number] {
    if (p.asset !== undefined) return [p.asset.w, p.asset.h];
    const def = getProp(p.prop);
    return [def?.w ?? 1, def?.h ?? 1];
}

export interface Prefab {
    id: string;
    kind: "room" | "building" | "clipboard" | "template";
    /** Display name (templates) */
    name?: string;
    w: number;
    h: number;
    cells: [number, number, FloorStyle][];
    edges: [string, EdgeOverride][];
    props: PrefabProp[];
}

// ---------------------------------------------------------------- builders

function rect(x: number, y: number, w: number, h: number, style: FloorStyle): [number, number, FloorStyle][] {
    const out: [number, number, FloorStyle][] = [];
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) out.push([x + i, y + j, style]);
    return out;
}

function circle(size: number, style: FloorStyle): [number, number, FloorStyle][] {
    const out: [number, number, FloorStyle][] = [];
    const c = size / 2;
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const dx = x + 0.5 - c;
            const dy = y + 0.5 - c;
            if (dx * dx + dy * dy <= c * c) out.push([x, y, style]);
        }
    }
    return out;
}

/** A vertical dividing wall along x from y0 to y1 (exclusive), with optional doors at given rows. */
function vWall(x: number, y0: number, y1: number, doorRows: number[] = []): [string, EdgeOverride][] {
    const out: [string, EdgeOverride][] = [];
    for (let y = y0; y < y1; y++) out.push([`${x},${y},v`, { kind: doorRows.includes(y) ? "door" : "wall" }]);
    return out;
}

function hWall(y: number, x0: number, x1: number, doorCols: number[] = []): [string, EdgeOverride][] {
    const out: [string, EdgeOverride][] = [];
    for (let x = x0; x < x1; x++) out.push([`${x},${y},h`, { kind: doorCols.includes(x) ? "door" : "wall" }]);
    return out;
}

export const PREFABS: Prefab[] = [
    // ---- rooms
    { id: "square-room", kind: "room", w: 5, h: 5, cells: rect(0, 0, 5, 5, "stone"), edges: [], props: [] },
    { id: "corridor", kind: "room", w: 1, h: 6, cells: rect(0, 0, 1, 6, "stone"), edges: [], props: [] },
    { id: "round-tower", kind: "room", w: 7, h: 7, cells: circle(7, "stone"), edges: [], props: [] },
    {
        id: "l-shape",
        kind: "room",
        w: 6,
        h: 6,
        cells: [...rect(0, 0, 3, 6, "stone"), ...rect(3, 3, 3, 3, "stone")],
        edges: [],
        props: [],
    },
    // ---- buildings
    {
        id: "house",
        kind: "building",
        w: 7,
        h: 5,
        cells: rect(0, 0, 7, 5, "wood"),
        edges: [
            ["3,5,h", { kind: "door" }], // front door (bottom wall)
            ["0,2,v", { kind: "window" }],
            ...vWall(4, 0, 5, [3]), // bedroom wall with a door
        ],
        props: [
            { prop: "table", x: 1, y: 1, rot: 0 },
            { prop: "chair", x: 1, y: 2, rot: 2 },
            { prop: "chair", x: 2, y: 2, rot: 2 },
            { prop: "chest", x: 0, y: 4, rot: 0 },
            { prop: "bed", x: 6, y: 0, rot: 0 },
            { prop: "chest", x: 5, y: 0, rot: 0 },
        ],
    },
    {
        id: "tavern",
        kind: "building",
        w: 10,
        h: 7,
        cells: rect(0, 0, 10, 7, "wood"),
        edges: [
            ["4,7,h", { kind: "door" }],
            ["5,7,h", { kind: "door" }],
            ["0,3,v", { kind: "window" }],
            ["10,3,v", { kind: "window" }],
            ...hWall(2, 6, 10, [7]), // kitchen in the back corner
            ...vWall(6, 0, 2),
        ],
        props: [
            { prop: "round-table", x: 1, y: 1, rot: 0 },
            { prop: "round-table", x: 1, y: 4, rot: 0 },
            { prop: "round-table", x: 4, y: 3, rot: 0 },
            { prop: "chair", x: 0, y: 1, rot: 1 },
            { prop: "chair", x: 3, y: 1, rot: 3 },
            { prop: "chair", x: 0, y: 4, rot: 1 },
            { prop: "chair", x: 3, y: 5, rot: 3 },
            { prop: "table", x: 7, y: 4, rot: 1 }, // the bar
            { prop: "table", x: 8, y: 3, rot: 0 },
            { prop: "barrel", x: 9, y: 5, rot: 0 },
            { prop: "barrel", x: 9, y: 6, rot: 0 },
            { prop: "campfire", x: 8, y: 0, rot: 0 },
            { prop: "crate", x: 6, y: 0, rot: 0 },
            { prop: "barrel", x: 9, y: 1, rot: 0 },
        ],
    },
    {
        id: "shop",
        kind: "building",
        w: 6,
        h: 6,
        cells: rect(0, 0, 6, 6, "stone"),
        edges: [
            ["2,6,h", { kind: "door" }],
            ["4,6,h", { kind: "window" }],
            ...vWall(4, 0, 2),
            ...hWall(2, 4, 6, [5]), // stockroom
        ],
        props: [
            { prop: "table", x: 1, y: 2, rot: 0 }, // counter
            { prop: "bookshelf", x: 0, y: 0, rot: 0 },
            { prop: "bookshelf", x: 2, y: 0, rot: 0 },
            { prop: "crate", x: 4, y: 0, rot: 0 },
            { prop: "crate", x: 5, y: 0, rot: 0 },
            { prop: "barrel", x: 5, y: 1, rot: 0 },
            { prop: "chest", x: 0, y: 5, rot: 0 },
            { prop: "barrel", x: 5, y: 5, rot: 0 },
        ],
    },
];

export function getPrefab(id: string): Prefab | undefined {
    return PREFABS.find((p) => p.id === id);
}

// ---------------------------------------------------------------- rotation and placement

/** Rotate a point on the cell-corner lattice 90 degrees clockwise inside a box of height h. */
function rotateVertex([x, y]: [number, number], h: number): [number, number] {
    return [h - y, x];
}

function edgeFromVertices(a: [number, number], b: [number, number]): string {
    if (a[1] === b[1]) return `${Math.min(a[0], b[0])},${a[1]},h`;
    return `${a[0]},${Math.min(a[1], b[1])},v`;
}

function edgeVertices(key: string): [[number, number], [number, number]] {
    const [xs, ys, o] = key.split(",");
    const x = Number(xs);
    const y = Number(ys);
    return o === "h"
        ? [
              [x, y],
              [x + 1, y],
          ]
        : [
              [x, y],
              [x, y + 1],
          ];
}

/** Rotate a prefab a quarter turn clockwise. */
function rotateOnce(prefab: Prefab): Prefab {
    const { w, h } = prefab;
    return {
        ...prefab,
        w: h,
        h: w,
        cells: prefab.cells.map(([x, y, style]) => [h - 1 - y, x, style]),
        edges: prefab.edges.map(([key, value]) => {
            const [a, b] = edgeVertices(key);
            return [edgeFromVertices(rotateVertex(a, h), rotateVertex(b, h)), value];
        }),
        props: prefab.props.map((p) => {
            const [pw, phh] = prefabPropSize(p);
            const [, ph] = propSize(pw, phh, p.rot);
            return { ...p, x: h - p.y - ph, y: p.x, rot: (p.rot + 1) % 4 };
        }),
    };
}

/** Rotate a prefab clockwise by a number of quarter turns. */
export function rotatePrefab(prefab: Prefab, quarterTurns: number): Prefab {
    let current = prefab;
    const turns = ((quarterTurns % 4) + 4) % 4;
    for (let t = 0; t < turns; t++) current = rotateOnce(current);
    return current;
}

/** Footprint of a w x h prop after `rot` quarter turns. */
export function propSize(w: number, h: number, rot: number): [number, number] {
    return rot % 2 === 0 ? [w, h] : [h, w];
}

/** Move a prefab so it's centred on a cell. */
export function placePrefab(prefab: Prefab, centerX: number, centerY: number): Prefab {
    const ox = centerX - Math.floor(prefab.w / 2);
    const oy = centerY - Math.floor(prefab.h / 2);
    return {
        ...prefab,
        cells: prefab.cells.map(([x, y, s]) => [x + ox, y + oy, s]),
        edges: prefab.edges.map(([key, value]) => {
            const [xs, ys, o] = key.split(",");
            return [`${Number(xs) + ox},${Number(ys) + oy},${o}`, value];
        }),
        props: prefab.props.map((p) => ({ ...p, x: p.x + ox, y: p.y + oy })),
    };
}

/** Top-left cell of a single prop of the given footprint centred on a cell. */
export function propOrigin(centerX: number, centerY: number, w: number, h: number): [number, number] {
    return [centerX - Math.floor(w / 2), centerY - Math.floor(h / 2)];
}

// ---------------------------------------------------------------- user stamps

export interface CustomStamp {
    name: string;
    assetId: number;
    fileHash: string;
    w: number;
    h: number;
    blocks: boolean;
}
