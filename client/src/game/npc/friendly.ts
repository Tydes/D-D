// Friendly NPCs for the "Add token" window. Each one uses an SRD 5.2 stat block as its numbers (a shopkeeper
// fights like a Commoner, a town guard like a Guard…), renamed, with the block it's based on shown under the name.

export type FriendlyGroup = "town" | "travellers" | "magical" | "story" | "generic";

export interface FriendlyNpc {
    name: string;
    group: FriendlyGroup;
    /** The SRD monster whose numbers it uses (an id in monsters.json) */
    base: string;
    /** Changes to the base block (e.g. a child is Small with fewer hit points) */
    size?: string;
    hp?: number;
}

export const FRIENDLY_GROUPS: FriendlyGroup[] = ["town", "travellers", "magical", "story", "generic"];

const town: [string, string][] = [
    ["Innkeeper", "commoner"],
    ["Bartender", "commoner"],
    ["Shopkeeper", "commoner"],
    ["Blacksmith", "tough"],
    ["Farmer", "commoner"],
    ["Baker", "commoner"],
    ["Butcher", "commoner"],
    ["Stable hand", "commoner"],
    ["Town guard", "guard"],
    ["Guard captain", "guard-captain"],
    ["Mayor", "noble"],
    ["Village elder", "commoner"],
    ["Town clerk", "commoner"],
    ["Priest", "priest"],
    ["Healer", "priest-acolyte"],
    ["Herbalist", "commoner"],
    ["Hunter", "scout"],
    ["Fisherman", "commoner"],
    ["Tailor", "commoner"],
    ["Carpenter", "commoner"],
    ["Librarian", "commoner"],
    ["Teacher", "commoner"],
    ["Street performer", "commoner"],
    ["Beggar", "commoner"],
    ["Friendly local", "commoner"],
];

const travellers: [string, string][] = [
    ["Travelling merchant", "commoner"],
    ["Caravan trader", "commoner"],
    ["Wandering bard", "commoner"],
    ["Friendly adventurer", "warrior-veteran"],
    ["Retired adventurer", "warrior-veteran"],
    ["Ranger", "scout"],
    ["Scout", "scout"],
    ["Guide", "scout"],
    ["Sailor", "pirate"],
    ["Ship captain", "pirate-captain"],
    ["Messenger", "commoner"],
    ["Courier", "commoner"],
    ["Pilgrim", "commoner"],
    ["Lost traveller", "commoner"],
    ["Treasure hunter", "scout"],
];

const magical: [string, string][] = [
    ["Wizard", "mage"],
    ["Witch", "mage"],
    ["Druid", "druid"],
    ["Sorcerer", "mage"],
    ["Alchemist", "mage"],
    ["Enchanter", "mage"],
    ["Familiar", "cat"],
    ["Talking animal", "mastiff"],
    ["Fairy", "sprite"],
    ["Friendly spirit", "ghost"],
    ["Forest guardian", "dryad"],
    ["Wise old sage", "archmage"],
    ["Magical librarian", "mage"],
];

const story: [string, string][] = [
    ["Quest giver", "noble"],
    ["Noble", "noble"],
    ["King or queen", "noble"],
    ["Prince or princess", "noble"],
    ["Royal advisor", "noble"],
    ["Guild master", "noble"],
    ["Merchant prince", "noble"],
    ["Famous hero", "knight"],
    ["Local legend", "warrior-veteran"],
    ["Mysterious stranger", "spy"],
    ["Informant", "spy"],
    ["Prisoner needing rescue", "commoner"],
    ["Friendly monster", "pseudodragon"],
    ["Deity's messenger", "deva"],
];

const generic: [string, string][] = [
    ["Child", "commoner"],
    ["Elderly person", "commoner"],
    ["Family member", "commoner"],
    ["Citizen", "commoner"],
    ["Worker", "commoner"],
    ["Servant", "commoner"],
    ["Guest", "commoner"],
    ["Visitor", "commoner"],
    ["Refugee", "commoner"],
    ["Unknown person", "commoner"],
];

function list(group: FriendlyGroup, entries: [string, string][]): FriendlyNpc[] {
    return entries.map(([name, base]) => ({ name, group, base }));
}

export const FRIENDLY_NPCS: FriendlyNpc[] = [
    ...list("town", town),
    ...list("travellers", travellers),
    ...list("magical", magical),
    ...list("story", story),
    ...list("generic", generic).map((n) => (n.name === "Child" ? { ...n, size: "Small", hp: 2 } : n)),
];
