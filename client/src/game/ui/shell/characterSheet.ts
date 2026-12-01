// Bridges to the 5e character sheet mod without the app depending on it.
// The sheet mod adds an "Open Character Sheet" entry to the token right-click
// menu; we reuse that entry, and read the numbers from the SRD mod's
// character service when it is loaded. If either mod is missing, the
// functions below just report that.

import { unref } from "vue";
import type { MaybeRefOrGetter, Ref } from "vue";

import type { Section } from "../../../core/components/contextMenu/types";
import type { LocalId } from "../../../core/id";
import { getModApi } from "../../../mods/apis";
import { getProperties } from "../../systems/properties/state";
import { uiState } from "../../systems/ui/state";

const SHEET_ENTRY_TITLE = "Open Character Sheet";
// The sheet reads characters through this SRD mod's service
const SRD_MOD_TAG = "srd-5-1";

type SectionLike = { title: string; action?: () => boolean | Promise<boolean>; subitems?: SectionLike[] };

function findAction(sections: readonly unknown[]): (() => boolean | Promise<boolean>) | undefined {
    for (const section of sections) {
        if (Array.isArray(section)) {
            const found = findAction(section);
            if (found !== undefined) return found;
            continue;
        }
        const s = section as SectionLike;
        if (s.title === SHEET_ENTRY_TITLE && s.action !== undefined) return s.action;
        if (s.subitems !== undefined) {
            const found = findAction(s.subitems);
            if (found !== undefined) return found;
        }
    }
    return undefined;
}

function sheetAction(shape: LocalId): (() => boolean | Promise<boolean>) | undefined {
    for (const entry of uiState.reactive.shapeContextMenuEntries) {
        const sections: Section[] = unref(entry)(shape);
        const action = findAction(sections);
        if (action !== undefined) return action;
    }
    return undefined;
}

export function canOpenCharacterSheet(shape: LocalId): boolean {
    return sheetAction(shape) !== undefined;
}

export function openCharacterSheet(shape: LocalId): boolean {
    const action = sheetAction(shape);
    if (action === undefined) return false;
    void action();
    return true;
}

// Only the parts of the SRD mod's character we show on the card
type DiceValue = { kind: "number"; value: number } | { kind: string };

export interface CharacterSummary {
    details?: { name?: string };
    state?: { hitPoints?: { current: number; temp: number } };
    hitPointMax?: DiceValue;
    armorClass?: DiceValue;
}

interface CharacterServiceLike {
    // Stored values without creating anything on the token; undefined when it has no character (or isn't loaded yet)
    read?(shape: LocalId): unknown;
    useCharacter(shape: MaybeRefOrGetter<LocalId | null | undefined>): Readonly<Ref<CharacterSummary | undefined>>;
}

export function getCharacterService(): CharacterServiceLike | undefined {
    const api = getModApi<{ character?: CharacterServiceLike }>(SRD_MOD_TAG);
    return api?.character;
}

export function numberOf(value: DiceValue | undefined): number | undefined {
    return value !== undefined && value.kind === "number" && "value" in value ? (value.value as number) : undefined;
}

/**
 * The token's name. Read from the full property store: the reactive copy only
 * holds tokens that have been selected, which made unselected tokens show "?".
 */
export function tokenName(shape: LocalId): string | undefined {
    const name = getProperties(shape)?.name;
    // "Unknown Shape" is the placeholder the app gives tokens without a name
    return name === undefined || name.trim() === "" || name === UNNAMED_PLACEHOLDER ? undefined : name;
}

export const UNNAMED_PLACEHOLDER = "Unknown Shape";
