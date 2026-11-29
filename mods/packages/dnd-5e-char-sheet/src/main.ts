import type { GameApi, ModEvents } from "@planarally/mod-api";
import { computed } from "vue";

import { bindApi, openedCharacterSheet } from "./context";
import { createShapeContextMenu } from "./menus";
import CharacterSheet from "./ui/CharacterSheet.vue";

// The simple sheet's friendly fonts; it falls back to system fonts when they can't load
function loadFonts(): void {
    const id = "dnd-5e-char-sheet-fonts";
    if (document.getElementById(id) !== null) return;
    const link = document.createElement("link");
    link.id = id;
    link.rel = "stylesheet";
    link.href = "https://fonts.googleapis.com/css2?family=Fredoka:wght@500;600&family=Nunito:wght@400;600;700;800&display=swap";
    document.head.append(link);
}

async function initGame(gameApi: GameApi): Promise<void> {
    bindApi(gameApi);
    loadFonts();

    gameApi.ui.shape.registerContextMenuEntry(createShapeContextMenu);

    gameApi.ui.modals.add({
        component: CharacterSheet,
        condition: computed(() => openedCharacterSheet.value !== null),
    });
}

export const events: ModEvents = {
    initGame,
};
