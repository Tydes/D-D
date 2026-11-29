import type { CompendiumEntry, CompendiumRegisterOptions, GameApi, ModEvents } from "@planarally/mod-api";

import generated from "./data/generated.json";

interface Collection {
    name: string;
    entries: CompendiumEntry[];
}

// Same layout as the SRD 5.1 mod, so the compendium can browse spells by level or school
const VIEWS: Record<string, CompendiumRegisterOptions["views"]> = {
    Spells: [
        {
            at: [],
            name: "Level",
            by: "level",
            order: ["Cantrip", "1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th"],
        },
        { at: [], name: "School", by: "school" },
    ],
    Equipment: [{ at: ["Weapons"], name: "Category", by: "category" }],
    Feats: [{ at: [], name: "Type", by: "type" }],
};

async function initGame(api: GameApi): Promise<void> {
    for (const collection of generated.collections as Collection[]) {
        api.compendium.register(collection.entries, { name: collection.name, views: VIEWS[collection.name] });
    }
}

export const events: ModEvents = {
    initGame,
};
