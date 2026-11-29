// Plain-English text and recommendations for the character creation guide.
// Keyed by the 2024 SRD ids; anything missing falls back to the compendium text.

export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8] as const;

export const ABILITY_ORDER = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"];

export const ABILITY_HINTS: Record<string, string> = {
    strength: "lifting, pushing, hitting with heavy weapons",
    dexterity: "agility, dodging, aiming",
    constitution: "toughness — more health",
    intelligence: "memory and reasoning",
    wisdom: "noticing things, willpower",
    charisma: "charm, persuading, lying",
};

export interface ClassGuide {
    desc: string;
    tag: string;
    // Highest first: the standard array goes out in this order
    abilities: string[];
}

export const CLASS_GUIDE: Record<string, ClassGuide> = {
    barbarian: {
        desc: "Hits hard and shrugs off damage with Rage.",
        tag: "Easy · tough",
        abilities: ["strength", "constitution", "dexterity", "wisdom", "charisma", "intelligence"],
    },
    bard: {
        desc: "Music magic: helps friends, charms foes.",
        tag: "Medium · support",
        abilities: ["charisma", "dexterity", "constitution", "wisdom", "intelligence", "strength"],
    },
    cleric: {
        desc: "Holy healer who can also fight.",
        tag: "Medium · healer",
        abilities: ["wisdom", "constitution", "strength", "dexterity", "charisma", "intelligence"],
    },
    druid: {
        desc: "Nature magic; can turn into animals.",
        tag: "Harder · flexible",
        abilities: ["wisdom", "constitution", "dexterity", "intelligence", "charisma", "strength"],
    },
    fighter: {
        desc: "Master of weapons and armour.",
        tag: "Easiest · tough",
        abilities: ["strength", "constitution", "dexterity", "wisdom", "charisma", "intelligence"],
    },
    monk: {
        desc: "Fast martial artist: punches and kicks.",
        tag: "Medium · fast",
        abilities: ["dexterity", "wisdom", "constitution", "strength", "intelligence", "charisma"],
    },
    paladin: {
        desc: "Holy knight: armour, sword and healing.",
        tag: "Easy · tough",
        abilities: ["strength", "charisma", "constitution", "wisdom", "dexterity", "intelligence"],
    },
    ranger: {
        desc: "Hunter and tracker, great with a bow.",
        tag: "Medium · ranged",
        abilities: ["dexterity", "wisdom", "constitution", "strength", "intelligence", "charisma"],
    },
    rogue: {
        desc: "Sneaky and skilled; big surprise attacks.",
        tag: "Easiest · sneaky",
        abilities: ["dexterity", "constitution", "wisdom", "intelligence", "charisma", "strength"],
    },
    sorcerer: {
        desc: "Magic in the blood; bends spells.",
        tag: "Medium · magic",
        abilities: ["charisma", "constitution", "dexterity", "wisdom", "intelligence", "strength"],
    },
    warlock: {
        desc: "Gets power from a mysterious patron.",
        tag: "Medium · magic",
        abilities: ["charisma", "constitution", "dexterity", "wisdom", "intelligence", "strength"],
    },
    wizard: {
        desc: "Learns spells from a spellbook.",
        tag: "Harder · magic",
        abilities: ["intelligence", "dexterity", "constitution", "wisdom", "charisma", "strength"],
    },
};

export const SPECIES_GUIDE: Record<string, string> = {
    dragonborn: "Dragon ancestry: a breath weapon and damage resistance.",
    dwarf: "Tough and sturdy; sees in the dark up to 120 ft.",
    elf: "Graceful and long-lived; resists charm, keen senses.",
    gnome: "Small and clever; hard to trick with magic.",
    goliath: "Giant ancestors give great strength; can grow Large.",
    halfling: "Small, lucky and brave.",
    human: "Adaptable: an extra skill and an extra origin feat.",
    orc: "Strong and relentless; bursts of speed in a fight.",
    tiefling: "Fiendish heritage: resistance and innate spells.",
};

export const KIND_TITLES: Record<string, string> = {
    skill: "Skills",
    expertise: "Expertise",
    language: "Languages",
    tool: "Tools",
    armor: "Armour training",
    weapon: "Weapon training",
    option: "Options",
    ability: "Ability bonus",
    spell: "Spells",
};

// The description part of a spell body (after the level line and the casting stats), cut to one short line
export function spellSummary(body: string): string {
    const parts = body.split("\n\n");
    const description = parts[2] ?? parts.at(-1) ?? "";
    const first = description.split(/(?<=\.)\s/)[0] ?? "";
    return first.length > 70 ? `${first.slice(0, 67)}…` : first;
}

export function firstSentence(text: string, max = 110): string {
    const first = text.replace(/\*+/g, "").split(/(?<=\.)\s/)[0] ?? "";
    return first.length > max ? `${first.slice(0, max - 3)}…` : first;
}
