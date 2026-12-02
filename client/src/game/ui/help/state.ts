// Help windows: the keyboard shortcut card and the Map Builder walkthrough.
import { reactive } from "vue";

export const helpState = reactive({ shortcuts: false, tour: false });

export function toggleShortcuts(): void {
    helpState.shortcuts = !helpState.shortcuts;
}
