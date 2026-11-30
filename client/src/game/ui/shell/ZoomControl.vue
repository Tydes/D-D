<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";

import { positionSystem } from "../../systems/position";
import { positionState } from "../../systems/position/state";

import ShellIcon from "./ShellIcon.vue";

const { t } = useI18n();

const STEP = 0.05;

const zoom = computed({
    get: () => positionState.reactive.zoomDisplay,
    set: (value: number) => positionSystem.setZoomDisplay(value, { invalidate: true, updateSectors: true, sync: true }),
});

function onInput(event: Event): void {
    // While dragging, zoom locally; the final value is saved on change
    const value = Number((event.target as HTMLInputElement).value);
    positionSystem.setZoomDisplay(value, { invalidate: true, updateSectors: true, sync: false });
}

function onChange(event: Event): void {
    zoom.value = Number((event.target as HTMLInputElement).value);
}
</script>

<template>
    <div class="zoom-control">
        <button
            :title="t('game.ui.shell.ZoomControl.zoom_out')"
            :aria-label="t('game.ui.shell.ZoomControl.zoom_out')"
            @click="zoom = zoom - STEP"
        >
            <ShellIcon name="minus" :size="15" />
        </button>
        <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            :value="zoom"
            :aria-label="t('game.ui.shell.ZoomControl.zoom')"
            @input="onInput"
            @change="onChange"
        />
        <button
            :title="t('game.ui.shell.ZoomControl.zoom_in')"
            :aria-label="t('game.ui.shell.ZoomControl.zoom_in')"
            @click="zoom = zoom + STEP"
        >
            <ShellIcon name="plus" :size="15" />
        </button>
        <button
            :title="t('game.ui.shell.ZoomControl.back_to_map')"
            :aria-label="t('game.ui.shell.ZoomControl.back_to_map')"
            @click="positionSystem.returnToBounds()"
        >
            <ShellIcon name="fit" :size="15" />
        </button>
    </div>
</template>

<style scoped lang="scss">
.zoom-control {
    pointer-events: auto;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 3px;

    border: solid 1px var(--pa-border);
    border-radius: 10px;
    background-color: var(--pa-panel);
    color: var(--pa-muted);
    color-scheme: var(--pa-color-scheme);
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.25);

    button {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 26px;
        height: 26px;
        padding: 0;
        border: none;
        border-radius: 6px;
        background: transparent;
        color: inherit;
        cursor: pointer;

        &:hover {
            background-color: var(--pa-panel-2);
            color: var(--pa-text);
        }
    }

    // Drawn by hand so it looks the same in every browser and theme
    input[type="range"] {
        appearance: none;
        width: 96px;
        height: 16px;
        margin: 0 4px;
        padding: 0;
        border: none;
        background: transparent;
        cursor: pointer;

        &::-webkit-slider-runnable-track {
            height: 4px;
            border-radius: 2px;
            background-color: var(--pa-border);
        }

        &::-moz-range-track {
            height: 4px;
            border-radius: 2px;
            background-color: var(--pa-border);
        }

        &::-moz-range-progress {
            height: 4px;
            border-radius: 2px;
            background-color: var(--pa-primary);
        }

        &::-webkit-slider-thumb {
            appearance: none;
            width: 12px;
            height: 12px;
            margin-top: -4px;
            border: none;
            border-radius: 50%;
            background-color: var(--pa-primary);
        }

        &::-moz-range-thumb {
            width: 12px;
            height: 12px;
            border: none;
            border-radius: 50%;
            background-color: var(--pa-primary);
        }

        &:focus-visible {
            outline: solid 2px var(--pa-accent);
            outline-offset: 2px;
        }
    }
}
</style>
