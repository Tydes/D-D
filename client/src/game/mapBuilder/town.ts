/**
 * Town mode: outdoors is fully visible to players, closed buildings are not.
 *
 * Runs inside the fog (lighting) layer's draw for players, right after the fog has been painted
 * (opaque wherever the player can't see right now). It copies the map and grid layers *into* the fog
 * with "source-atop", clipped to the outdoors, so players see the streets and terrain through a faint
 * veil, while tokens out of their line of sight stay hidden underneath. Unexplored building interiors
 * (published Map Builder squares) are left fully fogged; explored ones get the usual faint memory.
 *
 * The room-wide part (daylight on, fog faint for the DM) is set by setTownMode() via location settings.
 */

import { g2l } from "../../core/conversions";
import { LayerName } from "../models/floor";
import type { FloorId } from "../models/floor";
import { renderingState } from "../rendering/state";
import { floorSystem } from "../systems/floors";
import { floorState } from "../systems/floors/state";
import { gameState } from "../systems/game/state";
import { locationSettingsSystem } from "../systems/settings/location";
import { locationSettingsState } from "../systems/settings/location/state";

import { parseCell } from "./grid";
import { grids } from "./state";
import { CELL } from "./walls";

import { mapBuilderSystem } from ".";

/** How much of the map shows through the fog outdoors (fog itself ≈ 10%). */
const TOWN_VISIBILITY = 0.9;
/** The DM's fog opacity in town mode. */
const TOWN_DM_FOG = 0.1;

export function isTownFloor(floorName: string | undefined): boolean {
    if (floorName === undefined) return false;
    return grids.get(floorName)?.settings.town === true;
}

/** Switch the current location between Town and Dungeon mode (DM only). */
export function setTownMode(town: boolean): void {
    if (!gameState.raw.isDm) return;
    const location = locationSettingsState.raw.activeLocation;
    // Every floor of the location follows, so stairs down into a cellar don't change the mode by surprise
    for (const floor of floorState.raw.floors) {
        mapBuilderSystem.setSettings(floor.name, { town });
    }
    // Town: daylight on, fog on but faint for the DM; players always get line of sight
    locationSettingsSystem.setFullFow(true, location, true);
    locationSettingsSystem.setFowLos(true, location, true);
    locationSettingsSystem.setAmbientLight(town, location, true);
    // undefined removes the location override, going back to the room-wide fog opacity
    locationSettingsSystem.setFowOpacity(town ? TOWN_DM_FOG : undefined, location, true);
    floorSystem.invalidateLightAllFloors();
}

/** Paint the outdoors into the fog for players (see the file comment). */
export function drawTownView(ctx: CanvasRenderingContext2D, floorId: FloorId): void {
    if (gameState.raw.isDm || !locationSettingsState.raw.fullFow.value) return;
    const floor = floorSystem.getFloor({ id: floorId }, false);
    if (floor === undefined || !isTownFloor(floor.name)) return;

    const sources = [LayerName.Map, LayerName.Grid]
        .map((name) => floorSystem.getLayer(floor, name)?.canvas)
        .filter((c): c is HTMLCanvasElement => c !== undefined && c.width > 0 && c.height > 0);
    if (sources.length === 0) return;

    const ratio = renderingState.pixelRatio.value;
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // Clip: the whole screen minus building interiors the player hasn't explored.
    // Interiors are merged into row runs; edges are rounded to whole pixels so neighbouring
    // rows share an edge exactly (no seams with the even-odd rule).
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    const grid = grids.get(floor.name);
    if (grid !== undefined) {
        const rows = new Map<number, number[]>();
        for (const key of grid.published.cells.keys()) {
            if (grid.explored.has(key)) continue;
            const [x, y] = parseCell(key);
            const row = rows.get(y);
            if (row === undefined) rows.set(y, [x]);
            else row.push(x);
        }
        const toPx = (gx: number, gy: number): [number, number] => {
            const p = g2l({ x: gx * CELL, y: gy * CELL } as Parameters<typeof g2l>[0]);
            return [Math.round(p.x * ratio), Math.round(p.y * ratio)];
        };
        for (const [y, xs] of rows) {
            xs.sort((a, b) => a - b);
            let start = xs[0]!;
            let prev = start;
            const flush = (): void => {
                const [x1, y1] = toPx(start, y);
                const [x2, y2] = toPx(prev + 1, y + 1);
                if (x2 < 0 || y2 < 0 || x1 > w || y1 > h) return;
                ctx.rect(x1, y1, x2 - x1, y2 - y1);
            };
            for (let i = 1; i < xs.length; i++) {
                if (xs[i] === prev + 1) {
                    prev = xs[i]!;
                    continue;
                }
                flush();
                start = xs[i]!;
                prev = start;
            }
            flush();
        }
    }
    ctx.clip("evenodd");

    ctx.globalCompositeOperation = "source-atop";
    ctx.globalAlpha = TOWN_VISIBILITY;
    // Whatever shows behind the canvases (when the floor has no background of its own),
    // otherwise empty ground would stay black under the fog
    ctx.fillStyle = pageBackground(sources[0]!);
    ctx.fillRect(0, 0, w, h);
    for (const canvas of sources) ctx.drawImage(canvas, 0, 0, w, h);
    ctx.restore();
}

function pageBackground(canvas: HTMLCanvasElement): string {
    let el: HTMLElement | null = canvas.parentElement;
    while (el !== null) {
        const colour = getComputedStyle(el).backgroundColor;
        if (colour !== "" && colour !== "transparent" && colour !== "rgba(0, 0, 0, 0)") return colour;
        el = el.parentElement;
    }
    return "#ffffff";
}
