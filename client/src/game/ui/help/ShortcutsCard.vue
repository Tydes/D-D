<script setup lang="ts">
// Keyboard shortcuts reference (press ? to open or close).
import { computed, onMounted, onUnmounted } from "vue";
import { useI18n } from "vue-i18n";

import Modal from "../../../core/components/modals/Modal.vue";
import { gameState } from "../../systems/game/state";
import { toolMap } from "../../tools/tools";
import { railShortcuts } from "../tools/rail";

import { helpState } from "./state";

const { t } = useI18n();
const isDm = computed(() => gameState.reactive.isDm);

interface Row {
    keys: string[];
    label: string;
}

const tools = computed<Row[]>(() =>
    [...railShortcuts.value].map(([tool, key]) => ({ keys: [String(key)], label: toolMap[tool].toolTranslation })),
);

const k = (key: string): string => t(`game.ui.help.keys.${key}`);

const general = computed<Row[]>(() => [
    { keys: ["?"], label: k("help") },
    { keys: ["Ctrl", "Z"], label: k("undo") },
    { keys: ["Ctrl", "Shift", "Z"], label: k("redo") },
    { keys: ["Ctrl", "C"], label: k("copy") },
    { keys: ["Ctrl", "V"], label: k("paste") },
    { keys: ["Delete"], label: k("delete") },
    { keys: ["D"], label: k("deselect") },
    { keys: ["X"], label: k("defeated") },
    { keys: ["Ctrl", "L"], label: k("lock") },
    { keys: ["←", "↑", "→", "↓"], label: k("arrows") },
    { keys: ["Page Up", "Page Down"], label: k("floors") },
    { keys: ["Ctrl", "0"], label: k("zoom_reset") },
    { keys: ["Ctrl", "U"], label: k("hide_ui") },
    { keys: ["N"], label: k("notes") },
    { keys: ["C"], label: k("compendium") },
    { keys: ["A"], label: k("assets") },
]);

const builder = computed<Row[]>(() => [
    { keys: ["P"], label: k("mb_paint") },
    { keys: ["R"], label: k("mb_rect") },
    { keys: ["C"], label: k("mb_corridor") },
    { keys: ["E"], label: k("mb_erase") },
    { keys: ["B"], label: k("mb_terrain") },
    { keys: ["W"], label: k("mb_wall") },
    { keys: ["D"], label: k("mb_door") },
    { keys: ["G"], label: k("mb_window") },
    { keys: ["L"], label: k("mb_light") },
    { keys: ["S"], label: k("mb_style") },
    { keys: ["T"], label: k("mb_stamp") },
    { keys: ["R", "Shift R"], label: k("mb_rotate") },
    { keys: ["V"], label: k("mb_select") },
    { keys: ["Ctrl", "D"], label: k("mb_duplicate") },
    { keys: ["Ctrl", "X"], label: k("mb_cut") },
    { keys: ["N"], label: k("mb_rooms") },
    { keys: ["M"], label: k("mb_markers") },
    { keys: ["U"], label: k("mb_stairs") },
    { keys: ["Esc"], label: k("mb_escape") },
]);

function close(): void {
    helpState.shortcuts = false;
}

// ? or Esc closes the card even when it has the focus
function onKey(event: KeyboardEvent): void {
    if (!helpState.shortcuts) return;
    if (event.key === "Escape" || (event.key === "?" && !(event.target instanceof HTMLInputElement))) {
        const inCard = (event.target as HTMLElement | null)?.closest(".shortcuts-modal") !== null;
        if (event.key === "Escape" || inCard) {
            event.preventDefault();
            event.stopPropagation();
            close();
        }
    }
}
onMounted(() => window.addEventListener("keydown", onKey, true));
onUnmounted(() => window.removeEventListener("keydown", onKey, true));
</script>

<template>
    <Modal :visible="helpState.shortcuts" colour="var(--pa-panel)" extra-class="shortcuts-modal" @close="close">
        <template #header="m">
            <div class="sc-header" draggable="true" @dragstart="m.dragStart" @dragend="m.dragEnd">
                {{ t("game.ui.help.shortcuts_title") }}
                <button class="sc-close" :title="t('common.close')" @click="close">×</button>
            </div>
        </template>
        <div class="sc-body">
            <section>
                <h3>{{ t("game.ui.help.tools") }}</h3>
                <div v-for="row of tools" :key="row.label" class="sc-row">
                    <span class="sc-keys"><kbd v-for="key of row.keys" :key="key">{{ key }}</kbd></span>
                    <span>{{ row.label }}</span>
                </div>
                <h3>{{ t("game.ui.help.general") }}</h3>
                <div v-for="row of general" :key="row.label" class="sc-row">
                    <span class="sc-keys"><kbd v-for="key of row.keys" :key="key">{{ key }}</kbd></span>
                    <span>{{ row.label }}</span>
                </div>
            </section>
            <section v-if="isDm">
                <h3>{{ t("game.ui.help.map_builder") }}</h3>
                <p class="sc-note">{{ t("game.ui.help.map_builder_note") }}</p>
                <div v-for="row of builder" :key="row.label" class="sc-row">
                    <span class="sc-keys"><kbd v-for="key of row.keys" :key="key">{{ key }}</kbd></span>
                    <span>{{ row.label }}</span>
                </div>
            </section>
        </div>
    </Modal>
</template>

<style scoped lang="scss">
.sc-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 16px;
    border-bottom: solid 1px var(--pa-border);
    color: var(--pa-text);
    font-size: 16px;
    font-weight: 700;
    cursor: move;
}

.sc-close {
    border: none;
    background: none;
    color: var(--pa-muted);
    font-size: 22px;
    line-height: 1;
    cursor: pointer;
}

.sc-body {
    display: flex;
    gap: 28px;
    max-height: 72vh;
    padding: 6px 18px 16px;
    overflow-y: auto;
    color: var(--pa-text);
    font-size: 13px;

    section {
        min-width: 280px;
    }

    h3 {
        margin: 14px 0 6px;
        color: var(--pa-primary);
        font-size: 11px;
        letter-spacing: 0.06em;
        text-transform: uppercase;
    }
}

.sc-note {
    margin: 0 0 6px;
    color: var(--pa-muted);
    font-size: 12px;
}

.sc-row {
    display: grid;
    grid-template-columns: 8rem 1fr;
    align-items: center;
    gap: 8px;
    padding: 3px 0;
}

.sc-keys {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
}

kbd {
    min-width: 1.4em;
    padding: 1px 6px;
    border: solid 1px var(--pa-border);
    border-bottom-width: 2px;
    border-radius: 5px;
    background-color: var(--pa-panel-2);
    color: var(--pa-text);
    font-family: inherit;
    font-size: 11px;
    font-weight: 700;
    text-align: center;
}
</style>
