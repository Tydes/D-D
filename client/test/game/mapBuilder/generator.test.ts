import { describe, expect, it } from "vitest";

import { generateDungeon } from "../../../src/game/mapBuilder/generator";
import { GridLayerData } from "../../../src/game/mapBuilder/grid";
import { detectRooms } from "../../../src/game/mapBuilder/rooms";

const area = { x: 0, y: 0, w: 50, h: 50 };
const options = {
    size: "medium" as const,
    roomStyle: "stone" as const,
    corridorStyle: "plain" as const,
    secretRooms: true,
    seed: 42,
};

describe("generateDungeon", () => {
    it("is the same for the same seed", () => {
        const a = generateDungeon(area, options);
        const b = generateDungeon(area, options);
        expect(a.cells).toEqual(b.cells);
        expect(a.edges).toEqual(b.edges);
    });

    it("stays inside the area", () => {
        const { cells } = generateDungeon(area, options);
        expect(cells.length).toBeGreaterThan(0);
        expect(cells.every(([x, y]) => x >= 0 && y >= 0 && x < 50 && y < 50)).toBe(true);
    });

    it("makes the requested number of rooms and some doors", () => {
        const d = generateDungeon(area, options);
        expect(d.rooms).toBeGreaterThanOrEqual(9);
        expect(d.edges.some(([, v]) => v?.kind === "door")).toBe(true);
    });

    it("connects everything into one walkable dungeon when doors are opened", () => {
        const d = generateDungeon(area, { ...options, secretRooms: false });
        const layer = new GridLayerData();
        layer.applyCells(d.cells);
        // Walls only: rooms are split by doors and walls, but ignoring doors everything should join up
        layer.applyEdges(d.edges.filter(([, v]) => v?.kind === "wall"));
        const regions = detectRooms(layer);
        // Corridors meet rooms through doors, which we removed, so all squares form one region
        expect(regions).toHaveLength(1);
    });

    it("adds secret doors when asked", () => {
        const d = generateDungeon(area, options);
        if (d.secretRooms > 0) expect(d.edges.some(([, v]) => v?.secret === true)).toBe(true);
    });
});
