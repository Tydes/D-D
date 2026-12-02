import { describe, expect, it } from "vitest";

import { edgeEquals, GridLayerData, insideMap, parseCell } from "../../../src/game/mapBuilder/grid";

function grid(
    cells: [number, number, number][],
    edges: [string, { kind: "wall" | "door" | "window"; locked?: boolean; secret?: boolean }][] = [],
): GridLayerData {
    const g = new GridLayerData();
    g.applyCells(cells);
    g.applyEdges(edges);
    return g;
}

describe("Map Builder grid data", () => {
    it("paints and erases squares (style 0 erases)", () => {
        const g = grid([
            [0, 0, 1],
            [1, 0, 2],
        ]);
        expect(g.getCell(1, 0)).toBe(2);
        g.applyCells([[1, 0, 0]]);
        expect(g.getCell(1, 0)).toBe(0);
        expect(g.cells.size).toBe(1);
    });

    it("bumps the version only when something changed", () => {
        const g = new GridLayerData();
        const v = g.version;
        g.applyCells([]);
        g.applyEdges([]);
        expect(g.version).toBe(v);
        g.applyCells([[0, 0, 1]]);
        expect(g.version).toBe(v + 1);
    });

    it("clones independently (the draft never changes the published copy)", () => {
        const published = grid([[0, 0, 1]], [["0,0,h", { kind: "door" }]]);
        const draft = published.clone();
        draft.applyCells([[5, 5, 1]]);
        draft.applyEdges([["0,0,h", null]]);
        expect(published.cells.has("5,5")).toBe(false);
        expect(published.edges.has("0,0,h")).toBe(true);
    });

    it("diffs draft to published and back (publish / discard)", () => {
        const published = grid(
            [
                [0, 0, 1],
                [1, 0, 1],
            ],
            [["1,0,v", { kind: "door" }]],
        );
        const draft = published.clone();
        draft.applyCells([
            [1, 0, 0],
            [2, 0, 3],
        ]);
        draft.applyEdges([
            ["1,0,v", { kind: "door", locked: true }],
            ["3,0,v", { kind: "window" }],
        ]);
        expect(published.equals(draft)).toBe(false);
        const { cells, edges } = published.diffTo(draft);
        const copy = published.clone();
        copy.applyCells(cells);
        copy.applyEdges(edges);
        expect(copy.equals(draft)).toBe(true);
        // and the other way
        const back = draft.diffTo(published);
        draft.applyCells(back.cells);
        draft.applyEdges(back.edges);
        expect(draft.equals(published)).toBe(true);
    });

    it("reads the server's chunked format", () => {
        // A 16x16 chunk at (1,0) with squares (16,0) = style 2 and (17,1) = style 5
        const bytes = new Uint8Array(256);
        bytes[0] = 2;
        bytes[16 + 1] = 5;
        const encoded = btoa(String.fromCodePoint(...bytes));
        const g = new GridLayerData();
        g.loadCells({ chunkSize: 16, chunks: { "1,0": encoded } });
        expect([...g.cells.entries()].toSorted()).toEqual([
            ["16,0", 2],
            ["17,1", 5],
        ]);
    });

    it("treats secret doors as walls when building walls", () => {
        const g = grid(
            [],
            [
                ["0,0,h", { kind: "door", secret: true }],
                ["1,0,h", { kind: "door" }],
            ],
        );
        expect(g.edgeKinds().get("0,0,h")).toBe("wall");
        expect(g.edgeKinds().get("1,0,h")).toBe("door");
    });

    it("compares edges with unlocked as the default", () => {
        expect(edgeEquals({ kind: "door" }, { kind: "door", locked: false })).toBe(true);
        expect(edgeEquals({ kind: "door" }, { kind: "door", locked: true })).toBe(false);
        expect(edgeEquals(null, undefined)).toBe(true);
    });

    it("knows what's inside the map size", () => {
        const size = { x: 0, y: 0, w: 10, h: 5 };
        expect(insideMap(size, 0, 0)).toBe(true);
        expect(insideMap(size, 9, 4)).toBe(true);
        expect(insideMap(size, 10, 4)).toBe(false);
        expect(insideMap(size, -1, 0)).toBe(false);
        expect(insideMap(null, 999, -999)).toBe(true);
        expect(parseCell("-3,7")).toEqual([-3, 7]);
    });
});

describe("Map Builder terrain (painted ground)", () => {
    it("paints, rubs out and bumps the terrain version", () => {
        const g = new GridLayerData();
        const v = g.terrainVersion;
        g.applyTerrain([
            [0, 0, 1],
            [1, 0, 10],
        ]);
        expect(g.getTerrain(1, 0)).toBe(10);
        expect(g.terrainVersion).toBe(v + 1);
        g.applyTerrain([[1, 0, 0]]);
        expect(g.terrain.size).toBe(1);
        // Terrain never touches floors or walls
        expect(g.cells.size).toBe(0);
        expect(g.edgeKinds().size).toBe(0);
    });

    it("counts as an unpublished change and diffs both ways", () => {
        const published = new GridLayerData();
        const draft = published.clone();
        draft.applyTerrain([
            [2, 2, 6],
            [3, 2, 6],
        ]);
        expect(published.equals(draft)).toBe(false);
        const { terrain } = published.diffTo(draft);
        expect(terrain.toSorted()).toEqual([
            [2, 2, 6],
            [3, 2, 6],
        ]);
        const back = draft.diffTo(published);
        draft.applyTerrain(back.terrain);
        expect(draft.equals(published)).toBe(true);
    });

    it("loads terrain from the server format", () => {
        const bytes = new Uint8Array(256);
        bytes[3] = 11;
        const g = new GridLayerData();
        g.loadTerrain({ chunkSize: 16, chunks: { "0,0": btoa(String.fromCodePoint(...bytes)) } });
        expect(g.getTerrain(3, 0)).toBe(11);
        g.loadTerrain(undefined);
        expect(g.terrain.size).toBe(0);
    });
});
