/**
 * Pure brush geometry for the Map Builder tool, in grid units (no PlanarAlly imports, unit tested).
 */

import { edgeKey } from "./outline";

export type Cell = [number, number];

/**
 * The edges of a straight wall drawn from `start` to `end` (grid units).
 * The wall follows whichever axis the drag mostly moves along and snaps to the nearest grid line.
 */
export function straightWallEdges(start: [number, number], end: [number, number]): string[] {
    const dx = end[0] - start[0];
    const dy = end[1] - start[1];
    const out: string[] = [];
    if (Math.abs(dy) >= Math.abs(dx)) {
        const x = Math.round(start[0]);
        const y0 = Math.floor(Math.min(start[1], end[1]));
        const y1 = Math.floor(Math.max(start[1], end[1]));
        for (let y = y0; y <= y1; y++) out.push(edgeKey(x, y, "v"));
    } else {
        const y = Math.round(start[1]);
        const x0 = Math.floor(Math.min(start[0], end[0]));
        const x1 = Math.floor(Math.max(start[0], end[0]));
        for (let x = x0; x <= x1; x++) out.push(edgeKey(x, y, "h"));
    }
    return out;
}

/** All cells on a straight line between two cells, so fast mouse moves don't leave gaps. */
export function lineCells(a: Cell, b: Cell): Cell[] {
    const out: Cell[] = [];
    let [x0, y0] = a;
    const [x1, y1] = b;
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    while (true) {
        out.push([x0, y0]);
        if (x0 === x1 && y0 === y1) break;
        const e2 = 2 * err;
        if (e2 >= dy) {
            err += dy;
            x0 += sx;
        }
        if (e2 <= dx) {
            err += dx;
            y0 += sy;
        }
    }
    return out;
}

export function rectangleCells(a: Cell, b: Cell): Cell[] {
    const out: Cell[] = [];
    const [minX, maxX] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
    const [minY, maxY] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
    for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) out.push([x, y]);
    return out;
}

/**
 * An L-shaped corridor from a to b: horizontal along a's row, then vertical along b's column
 * (or the other way round when `verticalFirst`). Width 2 adds a parallel lane.
 */
export function corridorCells(a: Cell, b: Cell, width: 1 | 2, verticalFirst: boolean): Cell[] {
    const cells = new Map<string, Cell>();
    const add = (x: number, y: number): void => {
        cells.set(`${x},${y}`, [x, y]);
    };
    const corner: Cell = verticalFirst ? [a[0], b[1]] : [b[0], a[1]];
    const segment = (from: Cell, to: Cell): void => {
        const horizontal = from[1] === to[1];
        for (const [x, y] of lineCells(from, to)) {
            add(x, y);
            if (width === 2) {
                if (horizontal) add(x, y + 1);
                else add(x + 1, y);
            }
        }
    };
    segment(a, corner);
    segment(corner, b);
    if (width === 2) add(corner[0] + 1, corner[1] + 1); // fill the inside of the bend
    return [...cells.values()];
}

export interface EdgeFeature {
    kind: "wall" | "door" | "window";
    locked?: boolean;
    dc?: number;
    secret?: boolean;
}

/** The two cells on either side of an edge. */
export function edgeNeighbours(key: string): [Cell, Cell] {
    const [xs, ys, o] = key.split(",");
    const x = Number(xs);
    const y = Number(ys);
    return o === "h"
        ? [
              [x, y - 1],
              [x, y],
          ]
        : [
              [x - 1, y],
              [x, y],
          ];
}

/**
 * What clicking an edge with the Door or Window brush does. Returns the new edge value
 * (null = no override), or undefined when nothing should change.
 *
 * - The edge must touch floor, otherwise there's nothing to put a door in.
 * - Clicking an edge that already has this feature removes it again: a boundary edge goes back to a
 *   plain wall (no override needed), an edge between two floor squares goes back to a dividing wall.
 * - Shift-clicking an existing door toggles its lock; locking uses `dc` as the Pick lock difficulty.
 */
export function clickEdgeFeature(
    key: string,
    kind: "door" | "window",
    current: EdgeFeature | undefined,
    isFloor: (x: number, y: number) => boolean,
    toggleLock: boolean,
    dc = 15,
    secret = false,
): EdgeFeature | null | undefined {
    const [a, b] = edgeNeighbours(key);
    const floorA = isFloor(a[0], a[1]);
    const floorB = isFloor(b[0], b[1]);
    if (!floorA && !floorB) return undefined;

    if (toggleLock) {
        if (kind !== "door" || current?.kind !== "door") return undefined;
        return current.locked === true ? { kind: "door", locked: false } : { kind: "door", locked: true, dc };
    }
    // Clicking a secret door reveals it (it becomes a normal door)
    if (kind === "door" && current?.kind === "door" && current.secret === true) {
        return { kind: "door", locked: current.locked, dc: current.dc };
    }
    if (current?.kind === kind) {
        return floorA && floorB ? { kind: "wall" } : null;
    }
    return kind === "door" && secret ? { kind: "door", secret: true } : { kind };
}
