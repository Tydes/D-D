import { describe, expect, it } from "vitest";

import {
    clickEdgeFeature,
    corridorCells,
    edgeNeighbours,
    lineCells,
    rectangleCells,
    straightWallEdges,
} from "../../../src/game/mapBuilder/brushes";

const keys = (cells: [number, number][]): string[] => cells.map(([x, y]) => `${x},${y}`).sort();

describe("Map Builder brushes", () => {
    it("lineCells has no gaps on a fast diagonal drag", () => {
        const cells = lineCells([0, 0], [5, 2]);
        expect(cells[0]).toEqual([0, 0]);
        expect(cells[cells.length - 1]).toEqual([5, 2]);
        for (let i = 1; i < cells.length; i++) {
            const [ax, ay] = cells[i - 1]!;
            const [bx, by] = cells[i]!;
            expect(Math.max(Math.abs(ax - bx), Math.abs(ay - by))).toBe(1);
        }
    });

    it("rectangleCells works in any drag direction", () => {
        expect(rectangleCells([3, 3], [1, 2])).toHaveLength(6);
        expect(keys(rectangleCells([3, 3], [1, 2]))).toEqual(keys(rectangleCells([1, 2], [3, 3])));
    });

    it("corridorCells makes an L: horizontal first, vertical first with Shift", () => {
        const h = keys(corridorCells([0, 0], [3, 2], 1, false));
        expect(h).toEqual(
            keys([
                [0, 0],
                [1, 0],
                [2, 0],
                [3, 0],
                [3, 1],
                [3, 2],
            ]),
        );
        const v = keys(corridorCells([0, 0], [3, 2], 1, true));
        expect(v).toEqual(
            keys([
                [0, 0],
                [0, 1],
                [0, 2],
                [1, 2],
                [2, 2],
                [3, 2],
            ]),
        );
    });

    it("corridorCells width 2 has no hole at the bend", () => {
        const cells = new Set(keys(corridorCells([0, 0], [4, 4], 2, false)));
        // horizontal lane rows 0-1, vertical lane columns 4-5
        for (const k of ["0,0", "0,1", "3,1", "4,0", "4,1", "5,0", "5,1", "5,4", "4,4"])
            expect(cells.has(k)).toBe(true);
    });

    it("straightWallEdges draws a vertical wall on the nearest grid line", () => {
        expect(straightWallEdges([3.1, 0.4], [3.4, 3.6])).toEqual(["3,0,v", "3,1,v", "3,2,v", "3,3,v"]);
    });

    it("straightWallEdges draws a horizontal wall when dragging sideways, in either direction", () => {
        expect(straightWallEdges([4.5, 2.2], [1.2, 1.9])).toEqual(["1,2,h", "2,2,h", "3,2,h", "4,2,h"]);
    });
});

describe("Map Builder door and window clicks", () => {
    // A 3 x 1 room: cells (0,0) (1,0) (2,0)
    const floor = new Set(["0,0", "1,0", "2,0"]);
    const isFloor = (x: number, y: number): boolean => floor.has(`${x},${y}`);

    it("puts a door on an outer wall", () => {
        expect(clickEdgeFeature("1,0,h", "door", undefined, isFloor, false)).toEqual({ kind: "door" });
    });

    it("ignores edges with no floor next to them", () => {
        expect(clickEdgeFeature("5,5,h", "door", undefined, isFloor, false)).toBeUndefined();
    });

    it("removing a door on an outer wall leaves a plain wall (no override)", () => {
        expect(clickEdgeFeature("1,0,h", "door", { kind: "door" }, isFloor, false)).toBeNull();
    });

    it("removing a door between two floor squares puts the dividing wall back", () => {
        expect(clickEdgeFeature("1,0,v", "door", { kind: "door" }, isFloor, false)).toEqual({ kind: "wall" });
    });

    it("turns a door into a window", () => {
        expect(clickEdgeFeature("1,0,h", "window", { kind: "door" }, isFloor, false)).toEqual({ kind: "window" });
    });

    it("Shift-click toggles the lock on a door, and only on a door", () => {
        expect(clickEdgeFeature("1,0,h", "door", { kind: "door" }, isFloor, true)).toEqual({
            kind: "door",
            locked: true,
            dc: 15,
        });
        // Locking uses the DC chosen in the toolbar
        expect(clickEdgeFeature("1,0,h", "door", { kind: "door" }, isFloor, true, 18)).toEqual({
            kind: "door",
            locked: true,
            dc: 18,
        });
        expect(clickEdgeFeature("1,0,h", "door", { kind: "door", locked: true, dc: 18 }, isFloor, true)).toEqual({
            kind: "door",
            locked: false,
        });
        expect(clickEdgeFeature("1,0,h", "door", undefined, isFloor, true)).toBeUndefined();
        expect(clickEdgeFeature("1,0,h", "window", { kind: "window" }, isFloor, true)).toBeUndefined();
    });

    it("edgeNeighbours gives the cells above/below or left/right of an edge", () => {
        expect(edgeNeighbours("3,4,h")).toEqual([
            [3, 3],
            [3, 4],
        ]);
        expect(edgeNeighbours("3,4,v")).toEqual([
            [2, 4],
            [3, 4],
        ]);
    });
});
