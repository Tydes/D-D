/**
 * Stairs and ladders between floors.
 *
 * A link is stored on both floors (Map Builder settings, `links`): a square and the floor it leads to.
 * Anyone sees the stairs on the map. A token standing on a linked square gets a "Go up/down to …"
 * entry in its right-click menu (for the DM and the token's owners); the server checks and moves it,
 * and whoever took the stairs follows the token to the new floor.
 */

import type { LocalId } from "../../core/id";
import { i18n } from "../../i18n";
import { socket } from "../api/socket";
import { getGlobalId, getShape } from "../id";
import { accessSystem } from "../systems/access";
import { floorSystem } from "../systems/floors";
import { floorState } from "../systems/floors/state";
import { gameState } from "../systems/game/state";
import { registerContextMenuEntry } from "../systems/ui/mods";

import type { FloorLink } from "./grid";
import { grids } from "./state";
import { CELL } from "./walls";

import { mapBuilderSystem } from ".";

export function linksOf(floorName: string | undefined): readonly FloorLink[] {
    if (floorName === undefined) return [];
    return grids.get(floorName)?.settings.links ?? [];
}

function floorIndex(name: string): number {
    return floorState.raw.floors.findIndex((f) => f.name === name);
}

/** Add (or, if one is already there, remove) stairs/a ladder on a square, on both floors. */
export function toggleLink(fromFloor: string, toFloor: string, cell: string, ladder: boolean): void {
    if (fromFloor === toFloor) return;
    const existing = linksOf(fromFloor).find((l) => l.cell === cell);
    if (existing !== undefined) {
        mapBuilderSystem.setSettings(fromFloor, { links: linksOf(fromFloor).filter((l) => l.cell !== cell) });
        mapBuilderSystem.setSettings(existing.to, {
            links: linksOf(existing.to).filter((l) => !(l.cell === cell && l.to === fromFloor)),
        });
        return;
    }
    const up = floorIndex(toFloor) > floorIndex(fromFloor);
    const kind = (dir: boolean): FloorLink["kind"] => (ladder ? "ladder" : dir ? "up" : "down");
    mapBuilderSystem.setSettings(fromFloor, { links: [...linksOf(fromFloor), { cell, to: toFloor, kind: kind(up) }] });
    mapBuilderSystem.setSettings(toFloor, {
        links: [...linksOf(toFloor).filter((l) => l.cell !== cell), { cell, to: fromFloor, kind: kind(!up) }],
    });
    // Players need to be allowed onto both floors to use the stairs
    for (const name of [fromFloor, toFloor]) {
        const floor = floorSystem.getFloor({ name });
        if (floor !== undefined && !floor.playerVisible) floorSystem.setFloorPlayerVisible({ name }, true, true);
    }
}

function linkUnder(shapeId: LocalId): { link: FloorLink; cell: string } | undefined {
    const shape = getShape(shapeId);
    const floor = shape?.floor;
    if (shape === undefined || floor === undefined) return undefined;
    const c = shape.center;
    const cell = `${Math.floor(c.x / CELL)},${Math.floor(c.y / CELL)}`;
    const link = linksOf(floor.name).find((l) => l.cell === cell);
    return link === undefined ? undefined : { link, cell };
}

function takeLink(shapeId: LocalId, cell: string, to: string): Promise<boolean> {
    const uuid = getGlobalId(shapeId);
    if (uuid === undefined) return Promise.resolve(false);
    return new Promise((resolve) => {
        socket.emit("MapBuilder.Link.Take", { shape: uuid, cell }, (ok: boolean) => {
            // Follow the token to the new floor
            if (ok) floorSystem.selectFloor({ name: to }, true);
            resolve(ok);
        });
    });
}

let registered = false;

/** Right-click entry on tokens standing on stairs. */
export function registerLinkMenu(): void {
    if (registered) return;
    registered = true;
    registerContextMenuEntry((shapeId: LocalId) => {
        const found = linkUnder(shapeId);
        if (found === undefined) return [];
        if (!gameState.raw.isDm && !accessSystem.hasAccessTo(shapeId, "edit")) return [];
        const { link, cell } = found;
        const key = link.kind === "ladder" ? "ladder" : link.kind === "up" ? "up" : "down";
        return [
            {
                title: i18n.global.t(`game.ui.tools.MapBuilderTool.link_take_${key}`, { floor: link.to }),
                action: () => takeLink(shapeId, cell, link.to),
            },
        ];
    });
}
