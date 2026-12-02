import { describe, expect, it } from "vitest";

import { traceOutline } from "../../../src/game/mapBuilder/outline";
import {
    PREFABS,
    PROPS,
    getPrefab,
    placePrefab,
    propOrigin,
    propSize,
    rotatePrefab,
} from "../../../src/game/mapBuilder/stamps";
import type { Prefab } from "../../../src/game/mapBuilder/stamps";

const cellSet = (p: Prefab): Set<string> => new Set(p.cells.map(([x, y]) => `${x},${y}`));

describe("Map Builder stamps", () => {
    it("every prefab's cells, edges and props stay inside its box", () => {
        for (const prefab of PREFABS) {
            for (const [x, y] of prefab.cells) {
                expect(x >= 0 && y >= 0 && x < prefab.w && y < prefab.h, `${prefab.id} cell ${x},${y}`).toBe(true);
            }
            for (const p of prefab.props) {
                const def = PROPS.find((d) => d.id === p.prop);
                expect(def, `${prefab.id} uses unknown prop ${p.prop}`).toBeDefined();
                const [w, h] = propSize(def!.w, def!.h, p.rot);
                expect(
                    p.x >= 0 && p.y >= 0 && p.x + w <= prefab.w && p.y + h <= prefab.h,
                    `${prefab.id} ${p.prop}`,
                ).toBe(true);
            }
        }
    });

    it("every building door and window sits on a wall of its own floor", () => {
        for (const prefab of PREFABS.filter((p) => p.kind === "building")) {
            const outline = traceOutline(
                prefab.cells.map(([x, y]) => [x, y]),
                new Map(prefab.edges.map(([k, v]) => [k, v.kind])),
            );
            const doors = prefab.edges.filter(([, v]) => v.kind === "door").map(([k]) => k);
            expect(outline.doors.map((d) => d.key).sort()).toEqual(doors.sort());
        }
    });

    it("four quarter turns bring a prefab back to where it started", () => {
        for (const prefab of PREFABS) {
            const back = rotatePrefab(prefab, 4);
            expect(cellSet(back)).toEqual(cellSet(prefab));
            expect(new Set(back.edges.map(([k]) => k))).toEqual(new Set(prefab.edges.map(([k]) => k)));
        }
    });

    it("a quarter turn swaps width and height and keeps everything inside", () => {
        const house = getPrefab("house")!;
        const turned = rotatePrefab(house, 1);
        expect([turned.w, turned.h]).toEqual([house.h, house.w]);
        for (const [x, y] of turned.cells) expect(x >= 0 && y >= 0 && x < turned.w && y < turned.h).toBe(true);
        for (const p of turned.props) {
            const def = PROPS.find((d) => d.id === p.prop)!;
            const [w, h] = propSize(def.w, def.h, p.rot);
            expect(p.x >= 0 && p.y >= 0 && p.x + w <= turned.w && p.y + h <= turned.h).toBe(true);
        }
    });

    it("rotated doors stay on the rotated building's walls", () => {
        for (const prefab of PREFABS.filter((p) => p.kind === "building")) {
            for (let t = 1; t < 4; t++) {
                const r = rotatePrefab(prefab, t);
                const outline = traceOutline(
                    r.cells.map(([x, y]) => [x, y]),
                    new Map(r.edges.map(([k, v]) => [k, v.kind])),
                );
                const doors = r.edges.filter(([, v]) => v.kind === "door").map(([k]) => k);
                expect(outline.doors.map((d) => d.key).sort(), `${prefab.id} turned ${t}`).toEqual(doors.sort());
            }
        }
    });

    it("placePrefab centres the prefab on the clicked cell", () => {
        const room = getPrefab("square-room")!; // 5 x 5
        const placed = placePrefab(room, 10, 10);
        const xs = placed.cells.map(([x]) => x);
        const ys = placed.cells.map(([, y]) => y);
        expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([8, 12, 8, 12]);
    });

    it("propOrigin centres a prop footprint on a cell", () => {
        expect(propOrigin(5, 5, 2, 2)).toEqual([4, 4]);
        expect(propOrigin(5, 5, 1, 1)).toEqual([5, 5]);
    });
});

describe("built-in stamp content", () => {
    it("every prop has its image and a name", async () => {
        // Node's file functions (tests run in Node; the app's type settings don't include Node's types)
        const fsName = "node:fs";
        const { existsSync, readFileSync } = (await import(/* @vite-ignore */ fsName)) as {
            existsSync: (path: string) => boolean;
            readFileSync: (path: string, encoding: string) => string;
        };
        const { PROPS: props } = await import("../../../src/game/mapBuilder/stamps");
        const en = JSON.parse(readFileSync("src/locales/en.json", "utf8"));
        const names = en.game.ui.tools.MapBuilderTool;
        for (const prop of props) {
            expect(existsSync(`../server/static/img/stamps/${prop.id}.png`), prop.id).toBe(true);
            expect(names[`prop_${prop.id}`], prop.id).toBeTypeOf("string");
        }
    });

    it("every building's furniture is a known prop and sits on its floor", async () => {
        const { PREFABS: prefabs, getProp: prop } = await import("../../../src/game/mapBuilder/stamps");
        for (const prefab of prefabs) {
            const floor = new Set(prefab.cells.map(([x, y]) => `${x},${y}`));
            for (const p of prefab.props) {
                const def = prop(p.prop);
                expect(def, `${prefab.id}: ${p.prop}`).toBeDefined();
                const [w, h] = p.rot % 2 === 0 ? [def!.w, def!.h] : [def!.h, def!.w];
                for (let dy = 0; dy < h; dy++) {
                    for (let dx = 0; dx < w; dx++) {
                        expect(floor.has(`${p.x + dx},${p.y + dy}`), `${prefab.id}: ${p.prop} at ${p.x},${p.y}`).toBe(
                            true,
                        );
                    }
                }
            }
        }
    });

    it("every building's doors and windows are on its outline or inside", async () => {
        const { PREFABS: prefabs } = await import("../../../src/game/mapBuilder/stamps");
        for (const prefab of prefabs) {
            const floor = new Set(prefab.cells.map(([x, y]) => `${x},${y}`));
            for (const [key] of prefab.edges) {
                const [x, y, o] = key.split(",");
                const a = `${x},${y}`;
                const b = o === "h" ? `${x},${Number(y) - 1}` : `${Number(x) - 1},${y}`;
                expect(floor.has(a) || floor.has(b), `${prefab.id}: ${key}`).toBe(true);
            }
        }
    });
});
