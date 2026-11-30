import { describe, expect, it } from "vitest";

import { edgeKey, rectCells, traceOutline } from "../../../src/game/mapBuilder/outline";
import type { EdgeKind, GridPoint, WallPolyline } from "../../../src/game/mapBuilder/outline";

/** Total wall length in grid units, used to check that no edge is lost or duplicated. */
function wallLength(walls: WallPolyline[]): number {
    let total = 0;
    for (const w of walls) {
        const pts = w.closed ? [...w.points, w.points[0]!] : w.points;
        for (let i = 0; i < pts.length - 1; i++) {
            total += Math.abs(pts[i + 1]![0] - pts[i]![0]) + Math.abs(pts[i + 1]![1] - pts[i]![1]);
        }
    }
    return total;
}

/** Every polyline segment must be horizontal or vertical. */
function allAxisAligned(walls: WallPolyline[]): boolean {
    return walls.every((w) => {
        const pts = w.closed ? [...w.points, w.points[0]!] : w.points;
        for (let i = 0; i < pts.length - 1; i++) {
            if (pts[i]![0] !== pts[i + 1]![0] && pts[i]![1] !== pts[i + 1]![1]) return false;
        }
        return true;
    });
}

describe("Map Builder outline tracer", () => {
    it("returns nothing for an empty map", () => {
        const r = traceOutline([]);
        expect(r.walls).toEqual([]);
        expect(r.doors).toEqual([]);
        expect(r.windows).toEqual([]);
    });

    it("traces a single cell as one closed square", () => {
        const r = traceOutline([[0, 0]]);
        expect(r.walls).toHaveLength(1);
        expect(r.walls[0]!.closed).toBe(true);
        expect(r.walls[0]!.points).toEqual([
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
        ]);
    });

    it("merges a rectangle into 4 corners (no collinear points)", () => {
        const r = traceOutline(rectCells(2, 3, 6, 4));
        expect(r.walls).toHaveLength(1);
        expect(r.walls[0]!.points).toEqual([
            [2, 3],
            [8, 3],
            [8, 7],
            [2, 7],
        ]);
        expect(wallLength(r.walls)).toBe(20);
    });

    it("merges adjacent rooms into one outline with no wall between them", () => {
        const cells = [...rectCells(0, 0, 3, 3), ...rectCells(3, 0, 3, 3)];
        const r = traceOutline(cells);
        expect(r.walls).toHaveLength(1);
        expect(r.walls[0]!.points).toHaveLength(4);
        expect(wallLength(r.walls)).toBe(18);
    });

    it("traces an L-shape with 6 corners", () => {
        const cells = [...rectCells(0, 0, 2, 4), ...rectCells(2, 2, 3, 2)];
        const r = traceOutline(cells);
        expect(r.walls).toHaveLength(1);
        expect(r.walls[0]!.points).toHaveLength(6);
        expect(allAxisAligned(r.walls)).toBe(true);
    });

    it("gives a courtyard (hole) both an outer and an inner wall loop", () => {
        const cells = rectCells(0, 0, 5, 5).filter(([x, y]) => !(x >= 1 && x <= 3 && y >= 1 && y <= 3));
        const r = traceOutline(cells);
        const loops = r.walls.filter((w) => w.closed);
        expect(loops).toHaveLength(2);
        expect(wallLength(r.walls)).toBe(20 + 12);
    });

    it("walls both sides of a 1-cell corridor", () => {
        const r = traceOutline(rectCells(0, 0, 10, 1));
        expect(r.walls).toHaveLength(1);
        expect(r.walls[0]!.points).toEqual([
            [0, 0],
            [10, 0],
            [10, 1],
            [0, 1],
        ]);
    });

    it("handles cells touching only at a corner without gaps or crashes", () => {
        const cells: GridPoint[] = [
            [0, 0],
            [1, 1],
        ];
        const r = traceOutline(cells);
        // The shared corner (1,1) is a 4-way junction, so the outlines are split there.
        expect(wallLength(r.walls)).toBe(8);
        // Every polyline touching the junction must start or end exactly on it (no gap).
        const touching = r.walls.filter((w) => w.points.some((p) => p[0] === 1 && p[1] === 1));
        expect(touching.length).toBeGreaterThan(0);
        for (const w of touching) {
            expect(w.closed).toBe(false);
            const ends = [w.points[0]!, w.points[w.points.length - 1]!];
            expect(ends.some((p) => p[0] === 1 && p[1] === 1)).toBe(true);
        }
    });

    it("adds an internal dividing wall from an override and splits at the T-junctions", () => {
        // 6 x 3 room with an internal wall along x = 3
        const overrides = new Map<string, EdgeKind>([
            [edgeKey(3, 0, "v"), "wall"],
            [edgeKey(3, 1, "v"), "wall"],
            [edgeKey(3, 2, "v"), "wall"],
        ]);
        const r = traceOutline(rectCells(0, 0, 6, 3), overrides);
        expect(wallLength(r.walls)).toBe(18 + 3);
        expect(r.walls.every((w) => !w.closed)).toBe(true);
        // The internal wall is one merged segment from (3,0) to (3,3)
        expect(
            r.walls.some(
                (w) =>
                    JSON.stringify(w.points) ===
                    JSON.stringify([
                        [3, 0],
                        [3, 3],
                    ]),
            ),
        ).toBe(true);
    });

    it("turns a boundary edge into a door and leaves a gap in the wall", () => {
        const overrides = new Map<string, EdgeKind>([[edgeKey(2, 0, "h"), "door"]]);
        const r = traceOutline(rectCells(0, 0, 4, 4), overrides);
        expect(r.doors).toEqual([
            {
                key: "2,0,h",
                points: [
                    [2, 0],
                    [3, 0],
                ],
            },
        ]);
        expect(wallLength(r.walls)).toBe(16 - 1);
        expect(r.walls).toHaveLength(1);
        expect(r.walls[0]!.closed).toBe(false);
    });

    it("supports windows and internal doors", () => {
        const overrides = new Map<string, EdgeKind>([
            [edgeKey(0, 1, "v"), "window"], // boundary, left side
            [edgeKey(2, 1, "v"), "door"], // internal edge between (1,1) and (2,1)
        ]);
        const r = traceOutline(rectCells(0, 0, 4, 3), overrides);
        expect(r.windows.map((w) => w.key)).toEqual(["0,1,v"]);
        expect(r.doors.map((d) => d.key)).toEqual(["2,1,v"]);
        expect(wallLength(r.walls)).toBe(14 - 1);
    });

    it("ignores overrides on edges with no floor next to them", () => {
        const overrides = new Map<string, EdgeKind>([[edgeKey(50, 50, "h"), "door"]]);
        const r = traceOutline([[0, 0]], overrides);
        expect(r.doors).toEqual([]);
    });

    it("is deterministic regardless of cell order", () => {
        const cells = [...rectCells(0, 0, 4, 2), ...rectCells(2, 2, 2, 3), [7, 7] as GridPoint];
        const a = traceOutline(cells);
        const b = traceOutline([...cells].reverse());
        expect(a).toEqual(b);
    });

    it("keeps the same keys for walls that didn't change", () => {
        const roomA = rectCells(0, 0, 3, 3);
        const roomB = rectCells(10, 0, 3, 3);
        const before = traceOutline([...roomA, ...roomB]);
        const after = traceOutline([...roomA, ...roomB, [20, 20]]);
        const beforeKeys = new Set(before.walls.map((w) => w.key));
        expect(after.walls.filter((w) => beforeKeys.has(w.key))).toHaveLength(2);
    });

    it("traces a full 100 x 100 map quickly into a single 4-corner loop", () => {
        const start = performance.now();
        const r = traceOutline(rectCells(0, 0, 100, 100));
        const ms = performance.now() - start;
        expect(r.walls).toHaveLength(1);
        expect(r.walls[0]!.points).toHaveLength(4);
        expect(ms).toBeLessThan(500);
    });

    it("handles a worst-case 100 x 100 checkerboard (5,000 separate cells) quickly", () => {
        const cells = rectCells(0, 0, 100, 100).filter(([x, y]) => (x + y) % 2 === 0);
        const start = performance.now();
        const r = traceOutline(cells);
        const ms = performance.now() - start;
        expect(wallLength(r.walls)).toBe(5000 * 4);
        expect(allAxisAligned(r.walls)).toBe(true);
        expect(ms).toBeLessThan(1000);
    });
});
