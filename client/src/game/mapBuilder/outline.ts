/**
 * Map Builder outline tracer.
 *
 * Turns painted floor cells (plus optional per-edge overrides) into wall polylines,
 * door segments and window segments. Everything is in grid units: cell (x, y) covers
 * the square from (x, y) to (x + 1, y + 1). Multiply by the grid size to get world coordinates.
 *
 * This module is pure (no PlanarAlly imports) so it can be unit tested in isolation.
 *
 * Edge keys:
 *   "x,y,h" = the horizontal edge along the TOP of cell (x, y), from (x, y) to (x + 1, y)
 *   "x,y,v" = the vertical edge along the LEFT of cell (x, y), from (x, y) to (x, y + 1)
 */

export type EdgeKind = "wall" | "door" | "window";
export type EdgeOrientation = "h" | "v";
export type GridPoint = [number, number];

export interface WallPolyline {
    /** Stable key derived from the geometry, used to diff against existing wall shapes. */
    key: string;
    /** Vertices in grid units. For closed loops the first point is NOT repeated at the end. */
    points: GridPoint[];
    closed: boolean;
}

export interface EdgeSegment {
    /** The edge key ("x,y,h" or "x,y,v"), stable across regenerations. */
    key: string;
    points: [GridPoint, GridPoint];
}

export interface OutlineResult {
    walls: WallPolyline[];
    doors: EdgeSegment[];
    windows: EdgeSegment[];
}

export function cellKey(x: number, y: number): string {
    return `${x},${y}`;
}

export function edgeKey(x: number, y: number, o: EdgeOrientation): string {
    return `${x},${y},${o}`;
}

export function parseEdgeKey(key: string): { x: number; y: number; o: EdgeOrientation } {
    const [x, y, o] = key.split(",");
    return { x: Number(x), y: Number(y), o: o as EdgeOrientation };
}

export function edgeEndpoints(key: string): [GridPoint, GridPoint] {
    const { x, y, o } = parseEdgeKey(key);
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

/**
 * Decide what every relevant edge is.
 * - An edge with floor on exactly one side is a wall unless an override makes it a door or window.
 * - An edge with floor on both sides is only something if an override says so (internal wall/door/window).
 * - Overrides on edges with no floor on either side are ignored.
 */
export function classifyEdges(
    cells: ReadonlySet<string>,
    overrides: ReadonlyMap<string, EdgeKind>,
): Map<string, EdgeKind> {
    const result = new Map<string, EdgeKind>();

    const consider = (key: string, isBoundary: boolean): void => {
        if (result.has(key)) return;
        const override = overrides.get(key);
        if (override !== undefined) result.set(key, override);
        else if (isBoundary) result.set(key, "wall");
    };

    for (const c of cells) {
        const [xs, ys] = c.split(",");
        const x = Number(xs);
        const y = Number(ys);
        consider(edgeKey(x, y, "h"), !cells.has(cellKey(x, y - 1))); // top
        consider(edgeKey(x, y + 1, "h"), !cells.has(cellKey(x, y + 1))); // bottom
        consider(edgeKey(x, y, "v"), !cells.has(cellKey(x - 1, y))); // left
        consider(edgeKey(x + 1, y, "v"), !cells.has(cellKey(x + 1, y))); // right
    }
    return result;
}

function pointKey(p: GridPoint): string {
    return `${p[0]},${p[1]}`;
}

function comparePoints(a: GridPoint, b: GridPoint): number {
    return a[1] - b[1] || a[0] - b[0];
}

/** Remove vertices that lie on a straight line between their neighbours. */
function mergeCollinear(points: GridPoint[], closed: boolean): GridPoint[] {
    const n = points.length;
    if (n < 3) return points;
    const out: GridPoint[] = [];
    for (let i = 0; i < n; i++) {
        const isEnd = !closed && (i === 0 || i === n - 1);
        if (isEnd) {
            out.push(points[i]!);
            continue;
        }
        const prev = points[(i - 1 + n) % n]!;
        const cur = points[i]!;
        const next = points[(i + 1) % n]!;
        const cross = (cur[0] - prev[0]) * (next[1] - cur[1]) - (cur[1] - prev[1]) * (next[0] - cur[0]);
        if (cross !== 0) out.push(cur);
    }
    return out;
}

/**
 * Chain wall edges into polylines.
 * Vertices where 1, 3 or 4 wall edges meet are junctions: chains start and stop there.
 * Chains made only of degree-2 vertices are closed loops.
 */
export function chainWalls(wallEdges: Iterable<string>): WallPolyline[] {
    const adjacency = new Map<string, { point: GridPoint; edges: { edge: string; other: GridPoint }[] }>();
    const addAdj = (p: GridPoint, edge: string, other: GridPoint): void => {
        const k = pointKey(p);
        let entry = adjacency.get(k);
        if (entry === undefined) {
            entry = { point: p, edges: [] };
            adjacency.set(k, entry);
        }
        entry.edges.push({ edge, other });
    };

    const allEdges: string[] = [];
    for (const e of wallEdges) {
        const [a, b] = edgeEndpoints(e);
        addAdj(a, e, b);
        addAdj(b, e, a);
        allEdges.push(e);
    }

    // Deterministic ordering: walk vertices top-to-bottom, left-to-right, and their edges in a fixed order.
    const vertices = [...adjacency.values()].sort((a, b) => comparePoints(a.point, b.point));
    for (const v of vertices) v.edges.sort((a, b) => comparePoints(a.other, b.other));

    const visited = new Set<string>();
    const polylines: WallPolyline[] = [];

    const walk = (start: GridPoint, firstEdge: string, firstOther: GridPoint): GridPoint[] => {
        const points: GridPoint[] = [start];
        visited.add(firstEdge);
        let current = firstOther;
        while (true) {
            points.push(current);
            const entry = adjacency.get(pointKey(current))!;
            if (entry.edges.length !== 2) break; // reached a junction or a dead end
            const next = entry.edges.find((e) => !visited.has(e.edge));
            if (next === undefined) break; // loop closed
            visited.add(next.edge);
            current = next.other;
        }
        return points;
    };

    // 1. Open chains, starting from every junction / dead end.
    for (const v of vertices) {
        if (v.edges.length === 2) continue;
        for (const e of v.edges) {
            if (visited.has(e.edge)) continue;
            const points = mergeCollinear(walk(v.point, e.edge, e.other), false);
            polylines.push({ key: polylineKey(points, false), points, closed: false });
        }
    }

    // 2. Remaining edges belong to closed loops of degree-2 vertices.
    //    Starting at the top-left-most vertex guarantees we start on a corner.
    for (const v of vertices) {
        for (const e of v.edges) {
            if (visited.has(e.edge)) continue;
            const raw = walk(v.point, e.edge, e.other);
            raw.pop(); // the walk ends back at the start point; don't duplicate it
            const points = mergeCollinear(raw, true);
            polylines.push({ key: polylineKey(points, true), points, closed: true });
        }
    }

    return polylines;
}

function polylineKey(points: GridPoint[], closed: boolean): string {
    return `${closed ? "c" : "o"}:${points.map(pointKey).join(";")}`;
}

/** Full pipeline: painted cells + edge overrides → walls, doors and windows. */
export function traceOutline(
    cells: Iterable<GridPoint>,
    overrides: ReadonlyMap<string, EdgeKind> = new Map(),
): OutlineResult {
    const cellSet = new Set<string>();
    for (const [x, y] of cells) cellSet.add(cellKey(x, y));

    const classified = classifyEdges(cellSet, overrides);
    const wallEdges: string[] = [];
    const doors: EdgeSegment[] = [];
    const windows: EdgeSegment[] = [];

    for (const [key, kind] of classified) {
        if (kind === "wall") wallEdges.push(key);
        else if (kind === "door") doors.push({ key, points: edgeEndpoints(key) });
        else windows.push({ key, points: edgeEndpoints(key) });
    }

    const byKey = (a: EdgeSegment, b: EdgeSegment): number => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
    doors.sort(byKey);
    windows.sort(byKey);

    return { walls: chainWalls(wallEdges), doors, windows };
}

/** Helper: all cells of a w × h rectangle with its top-left corner at (x, y). */
export function rectCells(x: number, y: number, w: number, h: number): GridPoint[] {
    const out: GridPoint[] = [];
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) out.push([x + i, y + j]);
    return out;
}
