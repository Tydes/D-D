import { describe, expect, it } from "vitest";

import { corridorCells, lineCells, rectangleCells, straightWallEdges } from "../../../src/game/mapBuilder/brushes";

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
