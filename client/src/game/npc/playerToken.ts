import { getUnitDistance } from "../../core/conversions";
// Player tokens: a round token with the character's initials, controlled by one player (or nobody yet).
import type { GlobalPoint } from "../../core/geometry";
import type { LocalId } from "../../core/id";
import { FULL_SYNC, InvalidationMode, SyncMode } from "../../core/models/types";
import { LayerName } from "../models/floor";
import { CircularToken } from "../shapes/variants/circularToken";
import { accessSystem } from "../systems/access";
import { floorSystem } from "../systems/floors";
import { floorState } from "../systems/floors/state";
import { locationSettingsState } from "../systems/settings/location/state";

export const PLAYER_COLOURS = ["#2f6db5", "#3f8f5c", "#8a4fb8", "#c0782f", "#b5413f", "#2c8f9a", "#a08a2a", "#5f6b7a"];

function initials(name: string): string {
    const words = name.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return "?";
    if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
    return (words[0]![0]! + words.at(-1)![0]!).toUpperCase();
}

/** Places a player token on the current floor's token layer and gives `player` control of it (move, see, edit). */
export function placePlayerToken(options: {
    name: string;
    player: string | undefined;
    colour: string;
    at: GlobalPoint;
}): LocalId | undefined {
    const floor = floorState.currentFloor.value;
    if (floor === undefined) return undefined;
    const layer = floorSystem.getLayer(floor, LayerName.Tokens);
    if (layer === undefined) return undefined;
    const cell = getUnitDistance(locationSettingsState.raw.unitSize.value);
    const center = {
        x: (Math.floor(options.at.x / cell) + 0.5) * cell,
        y: (Math.floor(options.at.y / cell) + 0.5) * cell,
    } as GlobalPoint;
    const token = new CircularToken(center, cell * 0.46, initials(options.name), "10px sans-serif", undefined, {
        name: options.name,
        fillColour: options.colour,
        strokeColour: ["#f4f1ea"],
    });
    layer.addShape(token, SyncMode.FULL_SYNC, InvalidationMode.WITH_LIGHT);
    if (options.player !== undefined) {
        accessSystem.addAccess(token.id, options.player, { edit: true, movement: true, vision: true }, FULL_SYNC);
    }
    return token.id;
}
