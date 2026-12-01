import { describe, expect, it } from "vitest";

import { GridLayerData } from "../../../src/game/mapBuilder/grid";
import type { CellChange } from "../../../src/game/mapBuilder/grid";
import { detectRooms, roomAt, roomViews } from "../../../src/game/mapBuilder/rooms";

function layerWith(cells: [number, number][]): GridLayerData {
    const layer = new GridLayerData();
    layer.applyCells(cells.map(([x, y]) => [x, y, 1] as CellChange));
    return layer;
}

// A 4×2 block of squares
const block: [number, number][] = [];
for (let x = 0; x < 4; x++) for (let y = 0; y < 2; y++) block.push([x, y]);

describe("detectRooms", () => {
    it("treats one painted area as one room", () => {
        const rooms = detectRooms(layerWith(block));
        expect(rooms).toHaveLength(1);
        expect(rooms[0]!.anchor).toBe("0,0");
        expect(rooms[0]!.cells).toHaveLength(8);
    });

    it("splits rooms at an inner wall line", () => {
        const layer = layerWith(block);
        layer.applyEdges([
            ["2,0,v", { kind: "wall" }],
            ["2,1,v", { kind: "door" }],
        ]);
        const rooms = detectRooms(layer);
        expect(rooms.map((r) => r.anchor)).toEqual(["0,0", "2,0"]);
        expect(rooms.every((r) => r.cells.length === 4)).toBe(true);
    });

    it("keeps squares joined when only part of the line is walled", () => {
        const layer = layerWith(block);
        layer.applyEdges([["2,0,v", { kind: "wall" }]]);
        expect(detectRooms(layer)).toHaveLength(1);
    });

    it("finds separate painted areas", () => {
        expect(
            detectRooms(
                layerWith([
                    [0, 0],
                    [5, 5],
                ]),
            ),
        ).toHaveLength(2);
    });
});

describe("roomViews", () => {
    it("numbers rooms in reading order and keeps details when the anchor moves", () => {
        const layer = layerWith(block);
        layer.applyEdges([
            ["2,0,v", { kind: "wall" }],
            ["2,1,v", { kind: "wall" }],
        ]);
        const stored = [
            { anchor: "3,1", number: null, name: "Kitchen", description: "", notes: "", encounter: "", show: false },
        ];
        const views = roomViews(layer, stored);
        expect(views.map((v) => v.number)).toEqual([1, 2]);
        // The details were saved under a square of the second room, so they follow it
        expect(views[1]!.info.name).toBe("Kitchen");
        expect(views[1]!.info.anchor).toBe("2,0");
        expect(roomAt(views, 3, 1)?.anchor).toBe("2,0");
    });
});
