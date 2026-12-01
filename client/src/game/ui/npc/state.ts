// The "Add NPC" window: open/closed, and where on the map to place the tokens.
import { reactive } from "vue";

import type { GlobalPoint } from "../../../core/geometry";

export const addNpcState = reactive({
    open: false,
    /** Map position to place at; undefined = the middle of the screen */
    at: undefined as GlobalPoint | undefined,
});

export function openAddNpc(at?: GlobalPoint): void {
    addNpcState.at = at;
    addNpcState.open = true;
}
