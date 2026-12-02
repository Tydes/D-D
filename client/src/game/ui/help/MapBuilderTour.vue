<script setup lang="ts">
// A short walkthrough of the Map Builder: each step switches to the mode it talks about and highlights it.
import { computed, nextTick, ref, watch } from "vue";
import { useI18n } from "vue-i18n";

import type { MapBuilderMode } from "../../mapBuilder/state";
import { ToolName } from "../../models/tools";
import { activeTool } from "../../tools/tools";
import { mapBuilderTool } from "../../tools/variants/mapBuilder";

import { helpState } from "./state";

const { t } = useI18n();

interface Step {
    key: string;
    mode?: MapBuilderMode;
    /** What to highlight (a CSS selector) */
    target?: string;
}

const STEPS: Step[] = [
    { key: "welcome" },
    { key: "paint", mode: "paint" },
    { key: "shapes", mode: "rect" },
    { key: "doors", mode: "door" },
    { key: "stamps", mode: "stamp" },
    { key: "style", mode: "style" },
    { key: "lights", mode: "light" },
    { key: "rooms", mode: "rooms" },
    { key: "publish", target: "#top-bar .tb-primary, #top-bar .tb-segmented" },
    { key: "done" },
];

const index = ref(0);
const step = computed(() => STEPS[index.value]!);

let highlighted: Element[] = [];
function clearHighlight(): void {
    for (const el of highlighted) el.classList.remove("tour-highlight");
    highlighted = [];
}

async function show(): Promise<void> {
    clearHighlight();
    if (!helpState.tour) return;
    activeTool.value = ToolName.MapBuilder;
    const s = step.value;
    if (s.mode !== undefined) mapBuilderTool.setMode(s.mode);
    await nextTick();
    const selector = s.target ?? (s.mode !== undefined ? `.mb-mode[data-mode="${s.mode}"]` : undefined);
    if (selector === undefined) return;
    highlighted = [...document.querySelectorAll(selector)];
    for (const el of highlighted) el.classList.add("tour-highlight");
}

watch(
    () => helpState.tour,
    (on) => {
        if (on) index.value = 0;
        void show();
    },
);
watch(index, () => void show());

function next(): void {
    if (index.value < STEPS.length - 1) index.value++;
    else close();
}
function back(): void {
    if (index.value > 0) index.value--;
}
function close(): void {
    helpState.tour = false;
    clearHighlight();
}
</script>

<template>
    <div v-if="helpState.tour" class="mb-tour" role="dialog" :aria-label="t('game.ui.help.tour_title')">
        <div class="mt-head">
            <span class="mt-count">{{ index + 1 }} / {{ STEPS.length }}</span>
            <button class="mt-close" :title="t('common.close')" @click="close">×</button>
        </div>
        <h3>{{ t(`game.ui.help.tour.${step.key}_title`) }}</h3>
        <p>{{ t(`game.ui.help.tour.${step.key}`) }}</p>
        <div class="mt-buttons">
            <button v-if="index > 0" class="mt-back" @click="back">{{ t("game.ui.help.back") }}</button>
            <button class="mt-next" @click="next">
                {{ index === STEPS.length - 1 ? t("game.ui.help.finish") : t("game.ui.help.next") }}
            </button>
        </div>
    </div>
</template>

<style scoped lang="scss">
// Bottom middle of the map, clear of the sidebar (where the highlighted buttons are) and the dock
.mb-tour {
    pointer-events: auto;
    position: absolute;
    bottom: 80px;
    left: 50%;
    z-index: 15;
    width: 340px;
    padding: 12px 16px 14px;
    transform: translateX(-60%);
    border: solid 1px var(--pa-primary);
    border-radius: 12px;
    box-shadow: 0 8px 28px rgba(0, 0, 0, 0.4);
    background-color: var(--pa-panel);
    color: var(--pa-text);

    h3 {
        margin: 4px 0 6px;
        font-size: 15px;
    }

    p {
        margin: 0 0 12px;
        color: var(--pa-text);
        font-size: 13px;
        line-height: 1.5;
    }
}

.mt-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.mt-count {
    color: var(--pa-muted);
    font-size: 11px;
    font-weight: 700;
}

.mt-close {
    border: none;
    background: none;
    color: var(--pa-muted);
    font-size: 20px;
    line-height: 1;
    cursor: pointer;
}

.mt-buttons {
    display: flex;
    justify-content: flex-end;
    gap: 6px;

    button {
        padding: 6px 14px;
        border-radius: 8px;
        font: inherit;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
    }
}

.mt-back {
    border: solid 1px var(--pa-border);
    background: transparent;
    color: var(--pa-text);
}

.mt-next {
    border: none;
    background-color: var(--pa-primary);
    color: var(--pa-on-primary);
}
</style>

<style lang="scss">
// The thing a tour step talks about
.tour-highlight {
    position: relative;
    z-index: 1;
    outline: solid 2px var(--pa-primary) !important;
    outline-offset: 2px;
    animation: tour-pulse 1.4s ease-in-out infinite;
}

@keyframes tour-pulse {
    50% {
        outline-color: transparent;
    }
}
</style>
