/**
 * Map Builder grid storage (client side).
 *
 * Each floor has a draft (what the DM is editing) and a published copy (what players see, and what the
 * wall shapes are generated from). Cells are stored as "x,y" -> style id (1..255). Edges are
 * "x,y,h|v" -> { kind, locked? } overrides (see outline.ts for the edge key convention).
 *
 * The server stores cells in 16 x 16 chunks, each chunk a base64 string of 256 bytes.
 */

import { cellKey } from "./outline";
import type { EdgeKind, GridPoint } from "./outline";

export const CHUNK_SIZE = 16;

export interface EdgeValue {
    kind: EdgeKind;
    locked?: boolean;
    /** Lock difficulty for the Pick lock roll (doors only). */
    dc?: number;
    /** Secret door: works as a wall for everyone (and players see a wall) until the DM reveals it */
    secret?: boolean;
}

export interface ServerCells {
    chunkSize: number;
    chunks: Record<string, string>;
}

export type ServerEdges = Record<string, EdgeValue>;

/** [x, y, style] where style 0 means "erase" */
export type CellChange = [number, number, number];
/** [edge key, value] where null means "remove the override" */
export type EdgeChange = [string, EdgeValue | null];

export class GridLayerData {
    cells = new Map<string, number>();
    edges = new Map<string, EdgeValue>();
    /** Bumped on every change; used to cache derived geometry. */
    version = 0;

    clone(): GridLayerData {
        const c = new GridLayerData();
        c.cells = new Map(this.cells);
        c.edges = new Map(this.edges);
        c.version = this.version + 1;
        return c;
    }

    getCell(x: number, y: number): number {
        return this.cells.get(cellKey(x, y)) ?? 0;
    }

    applyCells(changes: readonly CellChange[]): void {
        for (const [x, y, style] of changes) {
            if (style === 0) this.cells.delete(cellKey(x, y));
            else this.cells.set(cellKey(x, y), style);
        }
        if (changes.length > 0) this.version++;
    }

    applyEdges(changes: readonly EdgeChange[]): void {
        for (const [key, value] of changes) {
            if (value === null) this.edges.delete(key);
            else this.edges.set(key, value);
        }
        if (changes.length > 0) this.version++;
    }

    cellPoints(): GridPoint[] {
        const out: GridPoint[] = [];
        for (const key of this.cells.keys()) {
            const comma = key.indexOf(",");
            out.push([Number(key.slice(0, comma)), Number(key.slice(comma + 1))]);
        }
        return out;
    }

    edgeKinds(): Map<string, EdgeKind> {
        const out = new Map<string, EdgeKind>();
        // Secret doors are walls until revealed
        for (const [key, value] of this.edges) out.set(key, value.secret === true ? "wall" : value.kind);
        return out;
    }

    // ---- server format

    loadCells(data: ServerCells | undefined): void {
        this.cells.clear();
        if (data === undefined) return;
        const size = data.chunkSize > 0 ? data.chunkSize : CHUNK_SIZE;
        for (const [chunkKey, encoded] of Object.entries(data.chunks)) {
            const [cxs, cys] = chunkKey.split(",");
            const cx = Number(cxs);
            const cy = Number(cys);
            const bytes = decodeBase64(encoded);
            for (let i = 0; i < bytes.length; i++) {
                const style = bytes[i]!;
                if (style === 0) continue;
                const x = cx * size + (i % size);
                const y = cy * size + Math.floor(i / size);
                this.cells.set(cellKey(x, y), style);
            }
        }
        this.version++;
    }

    /** Keys of all non-empty cells in server format data (used for explored memory). */
    static cellKeysFrom(data: ServerCells | undefined): Set<string> {
        const tmp = new GridLayerData();
        tmp.loadCells(data);
        return new Set(tmp.cells.keys());
    }

    loadEdges(data: ServerEdges | undefined): void {
        this.edges.clear();
        if (data !== undefined) {
            for (const [key, value] of Object.entries(data)) this.edges.set(key, { ...value });
        }
        this.version++;
    }

    /** Diff from this data to `target`, as changes that turn this into target. */
    diffTo(target: GridLayerData): { cells: CellChange[]; edges: EdgeChange[] } {
        const cells: CellChange[] = [];
        for (const [key, style] of target.cells) {
            if (this.cells.get(key) !== style) cells.push([...parseCell(key), style]);
        }
        for (const key of this.cells.keys()) {
            if (!target.cells.has(key)) cells.push([...parseCell(key), 0]);
        }
        const edges: EdgeChange[] = [];
        for (const [key, value] of target.edges) {
            const current = this.edges.get(key);
            if (current === undefined || !edgeEquals(current, value)) edges.push([key, { ...value }]);
        }
        for (const key of this.edges.keys()) {
            if (!target.edges.has(key)) edges.push([key, null]);
        }
        return { cells, edges };
    }

    equals(other: GridLayerData): boolean {
        const d = this.diffTo(other);
        return d.cells.length === 0 && d.edges.length === 0;
    }
}

export interface SunSettings {
    enabled: boolean;
    /** Direction the shadows point, in degrees (0 = right, 90 = down). */
    angle: number;
    /** Shadow length in squares. */
    length: number;
}

export interface WallSettings {
    style: "plain" | "stone" | "wood" | "cave" | "brick" | "image";
    width: "thin" | "medium" | "thick";
    /** Asset file hash, when style is "image" */
    image?: string;
}

export interface FloorSettings {
    sun?: SunSettings;
    /** Procedural background behind the map ("none" uses the floor's normal background colour/image). */
    background?: "none" | "parchment" | "stone" | "grass" | "water";
    walls?: WallSettings;
    /** Town mode: outdoors visible to players, closed buildings hidden (set for every floor of a location). */
    town?: boolean;
    /** Room details keyed by anchor square. Players only receive rooms with show = true (number and name). */
    rooms?: RoomInfo[];
    /** Stairs and ladders on this floor */
    links?: FloorLink[];
    /** Map area in squares; null or missing = unlimited. */
    size?: MapSize | null;
}

export interface RoomInfo {
    /** First square of the room in reading order, "x,y" */
    anchor: string;
    /** Manual number; null = automatic (reading order) */
    number: number | null;
    name: string;
    /** Read-aloud description */
    description: string;
    /** DM-only notes */
    notes: string;
    encounter: string;
    /** Show the room's number and name to players */
    show: boolean;
}

export interface FloorLink {
    /** Square, "x,y" */
    cell: string;
    /** Floor name it leads to */
    to: string;
    kind: "up" | "down" | "ladder";
}

export interface MapSize {
    x: number;
    y: number;
    w: number;
    h: number;
}

export const MAP_SIZE_PRESETS = { small: 30, medium: 60, large: 100 } as const;

export function insideMap(size: MapSize | null | undefined, x: number, y: number): boolean {
    if (size === null || size === undefined) return true;
    return x >= size.x && x < size.x + size.w && y >= size.y && y < size.y + size.h;
}

export const DEFAULT_WALLS: WallSettings = { style: "plain", width: "thin" };

export const DEFAULT_SUN: SunSettings = { enabled: false, angle: 135, length: 1.5 };

export class FloorGridState {
    draft = new GridLayerData();
    published = new GridLayerData();
    editing = false;
    /** Squares this player has seen ("x,y"). Only kept for players. */
    explored = new Set<string>();
    exploredVersion = 0;
    settings: FloorSettings = {};

    get hasUnpublishedChanges(): boolean {
        return !this.draft.equals(this.published);
    }
}

export function parseCell(key: string): [number, number] {
    const comma = key.indexOf(",");
    return [Number(key.slice(0, comma)), Number(key.slice(comma + 1))];
}

export function edgeEquals(a: EdgeValue | undefined | null, b: EdgeValue | undefined | null): boolean {
    if (a === undefined || a === null) return b === undefined || b === null;
    if (b === undefined || b === null) return false;
    return a.kind === b.kind && (a.locked ?? false) === (b.locked ?? false) && a.dc === b.dc;
}

function decodeBase64(encoded: string): Uint8Array {
    const binary = atob(encoded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
}
