// NPCs in combat: rolling their attacks and checks, and rolling them into initiative.
import { reactive, watch } from "vue";

import type { LocalId } from "../../core/id";
import { rollDice } from "../../mods/dice";
import { getAllShapes, getGlobalId } from "../id";
import { LayerName } from "../models/floor";
import { floorState } from "../systems/floors/state";
import { initiativeSystem } from "../systems/initiative";
import { sendInitiativeOptionSet } from "../systems/initiative/emits";
import { roomState } from "../systems/room/state";

import { rollFormula } from "./dice";
import { loadNpc } from "./store";
import { abilityMod } from "./types";
import type { StatBlock } from "./types";

// Who sees NPC rolls: just the DM, or everyone (remembered per browser)
const SHARE_KEY = "pa-npc-roll-share";
function readShare(): "none" | "all" {
    try {
        return localStorage.getItem(SHARE_KEY) === "all" ? "all" : "none";
    } catch {
        return "none";
    }
}
export const npcRollSettings = reactive({ share: readShare() });
watch(
    () => npcRollSettings.share,
    (value) => {
        try {
            localStorage.setItem(SHARE_KEY, value);
        } catch {
            // private mode etc.: not remembered
        }
    },
);

export function diceEnabled(): boolean {
    return roomState.reactive.enableDice;
}

/** Rolls through the app's dice roller (history, toast, 3D dice if on). */
export async function rollFor(expression: string, label: string, shape?: LocalId): Promise<void> {
    try {
        await rollDice(expression, { label, shareWith: npcRollSettings.share, shape });
    } catch {
        // rollDice already shows the error
    }
}

export function withBonus(bonus: number): string {
    return bonus >= 0 ? `1d20+${bonus}` : `1d20${bonus}`;
}

/** The initiative bonus: Dexterity modifier (2024 stat blocks list it as Initiative, which equals DEX for SRD monsters). */
export function initiativeBonus(stats: StatBlock): number {
    return abilityMod(stats.abilities[1] ?? 10);
}

/** Adds the NPC to the turn order (visible to players) and rolls its initiative. Returns the result. */
export function rollInitiative(shape: LocalId, stats: StatBlock): number | undefined {
    const global = getGlobalId(shape);
    if (global === undefined) return undefined;
    initiativeSystem.addInitiative(shape);
    // NPCs show in the players' turn order (name and health word only); the DM can still hide one there
    initiativeSystem.setOption(global, "isVisible", true);
    sendInitiativeOptionSet({ shape: global, option: "isVisible", value: true });
    const value = rollFormula(withBonus(initiativeBonus(stats))) ?? 10;
    initiativeSystem.setInitiative(global, value, true);
    return value;
}

/** Rolls initiative for every NPC token on the current floor. Returns how many were rolled. */
export async function rollInitiativeForFloor(): Promise<number> {
    const floor = floorState.currentFloor.value;
    if (floor === undefined) return 0;
    const tokens: LocalId[] = [];
    for (const shape of getAllShapes()) {
        if (shape.floor?.id === floor.id && shape.layer?.name === LayerName.Tokens) tokens.push(shape.id);
    }
    const blocks = await Promise.all(tokens.map((id) => loadNpc(id)));
    let count = 0;
    for (const [i, block] of blocks.entries()) {
        if (block === undefined) continue;
        rollInitiative(tokens[i]!, block.data.stats);
        count++;
    }
    return count;
}
