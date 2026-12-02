// NPC and monster stat blocks (the 2024 monster-manual layout) and the per-token data kept with them.

export interface StatEntry {
    name: string;
    desc: string;
    /** Attack bonus, when the entry is an attack */
    hit?: number;
    /** Damage dice, e.g. ["1d6+2"] */
    dmg?: string[];
}

export interface StatBlock {
    /** The SRD monster this came from (empty for a custom NPC) */
    id?: string;
    name: string;
    /** For named NPCs built on an SRD block: that block's name ("Commoner"), shown under the name */
    basedOn?: string;
    size: string;
    type: string;
    alignment?: string;
    ac: number;
    hp: number;
    hpRoll?: string;
    speed?: string;
    /** STR, DEX, CON, INT, WIS, CHA */
    abilities: number[];
    saves?: string;
    skills?: string;
    vulnerabilities?: string;
    resistances?: string;
    immunities?: string;
    senses?: string;
    languages?: string;
    cr?: string;
    xp?: number;
    traits?: StatEntry[];
    actions?: StatEntry[];
    bonusActions?: StatEntry[];
    reactions?: StatEntry[];
    legendary?: StatEntry[];
}

/** Kept with each NPC token; only the DM can read it. */
// (type aliases, not interfaces: DataBlocks need plain records)
export type NpcRole = "enemy" | "friendly";

export type NpcData = {
    stats: StatBlock;
    /** Friendly NPC or enemy (older tokens: enemy) */
    role?: NpcRole;
    hp: { current: number; max: number; temp: number };
    notes?: string;
};

export type HealthState = "healthy" | "hurt" | "bloodied" | "critical" | "down";

/** Kept with each NPC token; everyone can read it, only the DM writes it. */
export type NpcHealth = {
    state: HealthState;
    /** Whether players see the health word */
    show: boolean;
};

export const ABILITY_KEYS = ["str", "dex", "con", "int", "wis", "cha"] as const;

export const SIZE_CELLS: Record<string, number> = {
    Tiny: 1,
    Small: 1,
    Medium: 1,
    Large: 2,
    Huge: 3,
    Gargantuan: 4,
};

export function abilityMod(score: number): number {
    return Math.floor((score - 10) / 2);
}

export function signed(value: number): string {
    return value >= 0 ? `+${value}` : `${value}`;
}

export function healthState(current: number, max: number): HealthState {
    if (current <= 0) return "down";
    if (max <= 0) return "healthy";
    const pct = current / max;
    if (pct >= 1) return "healthy";
    if (pct > 0.5) return "hurt";
    if (pct > 0.25) return "bloodied";
    return "critical";
}

export function blankStatBlock(name: string): StatBlock {
    return {
        name,
        size: "Medium",
        type: "humanoid",
        ac: 12,
        hp: 10,
        speed: "30 ft.",
        abilities: [10, 10, 10, 10, 10, 10],
        cr: "0",
        actions: [],
    };
}
