// The "Add token" window: open/closed, which kind of token, and where on the map to place it.
import { reactive } from "vue";

import type { GlobalPoint } from "../../../core/geometry";

export type TokenKind = "player" | "npc" | "enemy";

export const addNpcState = reactive({
    open: false,
    /** Map position to place at; undefined = the middle of the screen */
    at: undefined as GlobalPoint | undefined,
    tab: "player" as TokenKind,
});

export function openAddToken(at?: GlobalPoint, tab?: TokenKind): void {
    addNpcState.at = at;
    if (tab !== undefined) addNpcState.tab = tab;
    addNpcState.open = true;
}

/** The enemy list (kept for older callers). */
export function openAddNpc(at?: GlobalPoint): void {
    openAddToken(at, "enemy");
}
