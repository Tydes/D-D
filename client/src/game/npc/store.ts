// NPC tokens: placing them, and reading/writing the stat block and health kept with each token.
//
// Both live in the existing shape DataBlock storage (saved on the server with the token):
// - "npc/stats": the stat block and hit points. Only the DM can read or write it.
// - "npc/health": a health word (Healthy … Down). Everyone can read it, only the DM writes it.
import { reactive } from "vue";

import { getUnitDistance } from "../../core/conversions";
import type { GlobalPoint } from "../../core/geometry";
import type { LocalId } from "../../core/id";
import { FULL_SYNC, InvalidationMode, SyncMode } from "../../core/models/types";
import { createDataBlock, getOrLoadDataBlock } from "../dataBlock";
import type { DataBlock } from "../dataBlock/db";
import type { DbRepr } from "../dataBlock/models";
import { getAllShapes, getGlobalId } from "../id";
import { LayerName } from "../models/floor";
import { CircularToken } from "../shapes/variants/circularToken";
import { floorSystem } from "../systems/floors";
import { floorState } from "../systems/floors/state";
import { gameState } from "../systems/game/state";
import { propertiesSystem } from "../systems/properties";
import { getProperties } from "../systems/properties/state";
import { locationSettingsState } from "../systems/settings/location/state";

import { healthState, SIZE_CELLS } from "./types";
import type { NpcData, NpcHealth, NpcRole, StatBlock } from "./types";

const SOURCE = "npc";

function repr(shape: LocalId, name: "stats" | "health"): DbRepr | undefined {
    const global = getGlobalId(shape);
    if (global === undefined) return undefined;
    return { source: SOURCE, name, category: "shape", shape: global };
}

/** The DM's stat block for a token, or undefined when the token isn't an NPC (or you aren't the DM). */
export async function loadNpc(shape: LocalId): Promise<DataBlock<NpcData, NpcData> | undefined> {
    if (!gameState.raw.isDm) return undefined;
    const r = repr(shape, "stats");
    if (r === undefined) return undefined;
    return await getOrLoadDataBlock<NpcData, NpcData>(r);
}

/** Health words of NPC tokens, for everyone. Filled by watchHealth. */
export const npcHealth = reactive(new Map<LocalId, NpcHealth>());
const watched = new Set<LocalId>();

/** Starts following an NPC token's health word (no-op for tokens that aren't NPCs). */
export async function watchHealth(shape: LocalId): Promise<void> {
    if (watched.has(shape)) return;
    watched.add(shape);
    const r = repr(shape, "health");
    if (r === undefined) return;
    await getOrLoadDataBlock<NpcHealth, NpcHealth>(r, {
        updateCallback: (value) => npcHealth.set(shape, value),
    }).then((block) => {
        if (block !== undefined) npcHealth.set(shape, block.data);
    });
}

/** What players are shown for a token: its health word, or undefined. */
export function shownHealth(shape: LocalId): NpcHealth | undefined {
    const health = npcHealth.get(shape);
    if (health === undefined) return undefined;
    if (!health.show && !gameState.reactive.isDm) return undefined;
    return health;
}

/** Saves new hit points: the DM's stat block, the public health word and the "defeated" cross. */
export function saveHp(shape: LocalId, block: DataBlock<NpcData, NpcData>, hp: NpcData["hp"]): void {
    const data: NpcData = { ...block.data, hp: { ...hp, current: Math.max(0, Math.min(hp.max, hp.current)) } };
    block.updateData(data);
    block.sync();
    updateHealth(shape, data);
    const down = data.hp.current <= 0;
    if ((getProperties(shape)?.isDefeated ?? false) !== down) propertiesSystem.setIsDefeated(shape, down, FULL_SYNC);
}

/** Saves an edited stat block / notes. */
export function saveNpc(shape: LocalId, block: DataBlock<NpcData, NpcData>, data: NpcData): void {
    block.updateData(data);
    block.sync();
    updateHealth(shape, data);
}

function updateHealth(shape: LocalId, data: NpcData, show?: boolean): void {
    const r = repr(shape, "health");
    if (r === undefined) return;
    const current = npcHealth.get(shape);
    const value: NpcHealth = {
        state: healthState(data.hp.current, data.hp.max),
        show: show ?? current?.show ?? true,
    };
    if (current?.state === value.state && current.show === value.show) return;
    npcHealth.set(shape, value);
    void getOrLoadDataBlock<NpcHealth, NpcHealth>(r).then((block) => {
        if (block === undefined) {
            createDataBlock<NpcHealth, NpcHealth>(r, value, {
                createOnServer: true,
                access: { read: "room", write: "dm" },
            });
        } else {
            block.updateData(value);
            block.sync();
        }
    });
}

/** Turns showing the health word to players on or off. */
export async function setHealthShown(shape: LocalId, show: boolean): Promise<void> {
    const block = await loadNpc(shape);
    if (block !== undefined) updateHealth(shape, block.data, show);
}

// Placing

function initials(name: string): string {
    const words = name.split(/\s+/).filter((w) => /[a-z]/i.test(w));
    if (words.length === 0) return "?";
    if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
    return (words[0]![0]! + words.at(-1)![0]!).toUpperCase();
}

/** The next free number for "Goblin Warrior 1", "Goblin Warrior 2", … */
function nextNumber(base: string): number {
    let highest = 0;
    const re = new RegExp(`^${base.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")} (\\d+)$`);
    for (const shape of getAllShapes()) {
        const m = re.exec(getProperties(shape.id)?.name ?? "");
        if (m !== null) highest = Math.max(highest, Number(m[1]));
    }
    return highest + 1;
}

export interface PlaceOptions {
    stats: StatBlock;
    count: number;
    /** Hit points for each token (rolled or average) */
    hp: (index: number) => number;
    /** Where to put the first token (the rest go in a row to its right) */
    at: GlobalPoint;
    /** Number the names ("Goblin 1", "Goblin 2") even for a single token */
    number: boolean;
    /** Friendly NPCs are teal, enemies maroon */
    role: NpcRole;
}

const ROLE_COLOURS: Record<NpcRole, { fill: string; stroke: string }> = {
    enemy: { fill: "#5b2333", stroke: "#e9d8a6" },
    friendly: { fill: "#1f5c56", stroke: "#d8efe9" },
};

/** Places NPC tokens on the current floor's token layer, each with its own stat block and hit points. */
export function placeNpcs(options: PlaceOptions): LocalId[] {
    const floor = floorState.currentFloor.value;
    if (floor === undefined) return [];
    const layer = floorSystem.getLayer(floor, LayerName.Tokens);
    if (layer === undefined) return [];

    const cell = getUnitDistance(locationSettingsState.raw.unitSize.value);
    const cells = SIZE_CELLS[options.stats.size] ?? 1;
    const radius = (cells * cell) / 2;
    const tiny = options.stats.size === "Tiny";
    // Snap the first token to the grid
    const startX = (Math.round(options.at.x / cell - cells / 2) + cells / 2) * cell;
    const startY = (Math.round(options.at.y / cell - cells / 2) + cells / 2) * cell;

    const base = options.stats.name;
    const numbered = options.number || options.count > 1;
    let n = numbered ? nextNumber(base) : 0;
    const ids: LocalId[] = [];
    for (let i = 0; i < options.count; i++) {
        const name = numbered ? `${base} ${n++}` : base;
        const center = { x: startX + i * cells * cell, y: startY } as GlobalPoint;
        const token = new CircularToken(
            center,
            tiny ? radius * 0.6 : radius * 0.92,
            numbered ? `${initials(base)}${n - 1}` : initials(base),
            "10px sans-serif",
            undefined,
            { name, fillColour: ROLE_COLOURS[options.role].fill, strokeColour: [ROLE_COLOURS[options.role].stroke] },
        );
        layer.addShape(token, SyncMode.FULL_SYNC, InvalidationMode.WITH_LIGHT);

        const max = Math.max(1, options.hp(i));
        const data: NpcData = { stats: options.stats, role: options.role, hp: { current: max, max, temp: 0 } };
        const r = repr(token.id, "stats");
        if (r !== undefined) {
            createDataBlock<NpcData, NpcData>(r, data, { createOnServer: true, access: { read: "dm", write: "dm" } });
            updateHealth(token.id, data, true);
        }
        ids.push(token.id);
    }
    return ids;
}

// My NPCs: stat blocks the DM saved to reuse, kept with the campaign (room), DM-only.

export type NpcLibrary = { npcs: StatBlock[] };
const LIBRARY: DbRepr = { source: SOURCE, name: "library", category: "room" };

export async function loadLibrary(): Promise<DataBlock<NpcLibrary, NpcLibrary> | undefined> {
    if (!gameState.raw.isDm) return undefined;
    return await getOrLoadDataBlock<NpcLibrary, NpcLibrary>(LIBRARY);
}

/** Saves a stat block to My NPCs (replacing one with the same name). */
export async function saveToLibrary(stats: StatBlock): Promise<void> {
    const block = await loadLibrary();
    const entry: StatBlock = { ...stats, id: undefined };
    if (block === undefined) {
        createDataBlock<NpcLibrary, NpcLibrary>(
            LIBRARY,
            { npcs: [entry] },
            { createOnServer: true, access: { read: "dm", write: "dm" } },
        );
        return;
    }
    const npcs = block.data.npcs.filter((n) => n.name !== stats.name);
    npcs.push(entry);
    npcs.sort((a, b) => a.name.localeCompare(b.name));
    block.updateData({ npcs });
    block.sync();
}

export async function removeFromLibrary(name: string): Promise<void> {
    const block = await loadLibrary();
    if (block === undefined) return;
    block.updateData({ npcs: block.data.npcs.filter((n) => n.name !== name) });
    block.sync();
}
