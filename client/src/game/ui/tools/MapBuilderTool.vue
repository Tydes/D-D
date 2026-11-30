<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";

import { GridType } from "../../../core/grid";
import { mapBuilderSystem } from "../../mapBuilder";
import { DEFAULT_SUN } from "../../mapBuilder/grid";
import type { CellChange, SunSettings } from "../../mapBuilder/grid";
import type { LightPreset, MapBuilderMode } from "../../mapBuilder/state";
import { ToolName } from "../../models/tools";
import { floorState } from "../../systems/floors/state";
import { gameSystem } from "../../systems/game";
import { locationSettingsSystem } from "../../systems/settings/location";
import { locationSettingsState } from "../../systems/settings/location/state";
import { activateTool } from "../../tools/tools";
import { mapBuilderTool } from "../../tools/variants/mapBuilder";

const { t } = useI18n();

const selected = mapBuilderTool.isActiveTool;
const state = mapBuilderTool.state;
const isDev = import.meta.env.DEV;

const isSquare = computed(() => locationSettingsState.reactive.gridType.value === GridType.Square);
const floorName = computed(() => floorState.currentFloor.value?.name);

const modes: { value: MapBuilderMode; icon: string; key: string }[] = [
    { value: "paint", icon: "paint-brush", key: "P" },
    { value: "rect", icon: "border-all", key: "R" },
    { value: "corridor", icon: "route", key: "C" },
    { value: "erase", icon: "eraser", key: "E" },
    { value: "wall", icon: "grip-lines", key: "W" },
    { value: "door", icon: "door-open", key: "D" },
    { value: "window", icon: "window-maximize", key: "G" },
    { value: "light", icon: "lightbulb", key: "L" },
];

const presets: { value: LightPreset; icon: string }[] = [
    { value: "candle", icon: "fire" },
    { value: "torch", icon: "fire" },
    { value: "lantern", icon: "lightbulb" },
];

// Location lighting switches, shown in Light mode (the same settings as in the location settings dialog)
const darkness = computed({
    get: () => locationSettingsState.reactive.fullFow.value,
    set: (v: boolean) => locationSettingsSystem.setFullFow(v, locationSettingsState.raw.activeLocation, true),
});
const lineOfSight = computed({
    get: () => locationSettingsState.reactive.fowLos.value,
    set: (v: boolean) => locationSettingsSystem.setFowLos(v, locationSettingsState.raw.activeLocation, true),
});
const daylight = computed({
    get: () => locationSettingsState.reactive.ambientLight.value,
    set: (v: boolean) => {
        locationSettingsSystem.setAmbientLight(v, locationSettingsState.raw.activeLocation, true);
        if (floorName.value !== undefined) mapBuilderSystem.invalidate(floorName.value); // sun shadows
    },
});

// Sun shadows are stored per floor. state.settingsVersion makes this re-read after changes.
const sun = computed<SunSettings>(() => {
    void state.settingsVersion;
    const name = floorName.value;
    return { ...DEFAULT_SUN, ...(name === undefined ? {} : mapBuilderSystem.peekGrid(name)?.settings.sun) };
});

function updateSun(change: Partial<SunSettings>): void {
    if (floorName.value === undefined) return;
    mapBuilderSystem.setSettings(floorName.value, { sun: { ...sun.value, ...change } });
}

const shadowArrow = computed(() => {
    const arrows = ["→", "↘", "↓", "↙", "←", "↖", "↑", "↗"];
    return arrows[Math.round(sun.value.angle / 45) % 8];
});

function resetExplored(): void {
    if (floorName.value === undefined) return;
    if (!window.confirm(t("game.ui.tools.MapBuilderTool.reset_explored_confirm"))) return;
    mapBuilderSystem.resetExplored(floorName.value);
}

function setLockDc(event: Event): void {
    const value = Number.parseInt((event.target as HTMLInputElement).value, 10);
    if (Number.isFinite(value)) state.lockDc = Math.min(40, Math.max(1, value));
}

function bake(): void {
    if (floorName.value === undefined || state.baking) return;
    void mapBuilderSystem.bake(floorName.value);
}

function edit(): void {
    if (floorName.value === undefined) return;
    mapBuilderSystem.setEditing(floorName.value, true);
}

function discard(): void {
    if (floorName.value === undefined) return;
    if (!window.confirm(t("game.ui.tools.MapBuilderTool.discard_confirm"))) return;
    mapBuilderSystem.discardDraft(floorName.value);
}

function previewAsPlayer(): void {
    activateTool(ToolName.Select);
    gameSystem.setFakePlayer(true);
}

function fillTest(): void {
    if (floorName.value === undefined) return;
    const cells: CellChange[] = [];
    for (let y = 0; y < 100; y++) for (let x = 0; x < 100; x++) cells.push([x, y, 1]);
    const start = performance.now();
    mapBuilderSystem.applyDraftChanges(floorName.value, cells, []);
    console.log(`[Map Builder] filled 100x100 in ${(performance.now() - start).toFixed(1)} ms`);
}
</script>

<template>
    <div v-if="selected" class="tool-detail map-builder">
        <template v-if="!isSquare">
            <div class="mb-hint">{{ t("game.ui.tools.MapBuilderTool.hex_disabled") }}</div>
        </template>
        <template v-else>
            <div class="mb-modes">
                <button
                    v-for="mode of modes"
                    :key="mode.value"
                    class="mb-mode"
                    :class="{ 'mb-mode-active': state.mode === mode.value }"
                    :title="`${t(`game.ui.tools.MapBuilderTool.${mode.value}`)} (${mode.key})`"
                    @click="mapBuilderTool.setMode(mode.value)"
                >
                    <font-awesome-icon :icon="mode.icon" />
                    <span>{{ t(`game.ui.tools.MapBuilderTool.${mode.value}`) }}</span>
                </button>
            </div>

            <div v-if="state.mode === 'corridor'" class="mb-row">
                <span>{{ t("game.ui.tools.MapBuilderTool.width") }}</span>
                <button
                    v-for="w of [1, 2] as const"
                    :key="w"
                    class="mb-small"
                    :class="{ 'mb-mode-active': state.corridorWidth === w }"
                    @click="state.corridorWidth = w"
                >
                    {{ w }}
                </button>
            </div>

            <div v-if="state.mode === 'door'" class="mb-row">
                <label for="mb-lock-dc">{{ t("game.ui.tools.MapBuilderTool.lock_dc") }}</label>
                <input
                    id="mb-lock-dc"
                    class="mb-number"
                    type="number"
                    min="1"
                    max="40"
                    :value="state.lockDc"
                    @change="setLockDc"
                    @keydown.stop
                />
            </div>

            <template v-if="state.mode === 'light'">
                <div class="mb-row">
                    <button
                        v-for="preset of presets"
                        :key="preset.value"
                        class="mb-small"
                        :class="{ 'mb-mode-active': state.lightPreset === preset.value }"
                        @click="state.lightPreset = preset.value"
                    >
                        <font-awesome-icon :icon="preset.icon" />
                        {{ t(`game.ui.tools.MapBuilderTool.preset_${preset.value}`) }}
                    </button>
                </div>
                <label class="mb-toggle">
                    <input v-model="darkness" type="checkbox" />
                    <span>{{ t("game.ui.tools.MapBuilderTool.darkness") }}</span>
                </label>
                <label class="mb-toggle">
                    <input v-model="lineOfSight" type="checkbox" />
                    <span>{{ t("game.ui.tools.MapBuilderTool.line_of_sight") }}</span>
                </label>
                <label class="mb-toggle" :class="{ 'mb-disabled': !darkness }">
                    <input v-model="daylight" type="checkbox" :disabled="!darkness" />
                    <span>{{ t("game.ui.tools.MapBuilderTool.daylight") }}</span>
                </label>
                <label class="mb-toggle" :class="{ 'mb-disabled': !darkness || !daylight }">
                    <input
                        type="checkbox"
                        :checked="sun.enabled"
                        :disabled="!darkness || !daylight"
                        @change="updateSun({ enabled: ($event.target as HTMLInputElement).checked })"
                    />
                    <span>{{ t("game.ui.tools.MapBuilderTool.sun_shadows") }}</span>
                </label>
                <template v-if="sun.enabled && darkness && daylight">
                    <div class="mb-row mb-slider">
                        <span>{{ t("game.ui.tools.MapBuilderTool.shadow_direction") }} {{ shadowArrow }}</span>
                        <input
                            type="range"
                            min="0"
                            max="359"
                            step="5"
                            :value="sun.angle"
                            @change="updateSun({ angle: Number(($event.target as HTMLInputElement).value) })"
                        />
                    </div>
                    <div class="mb-row mb-slider">
                        <span>{{ t("game.ui.tools.MapBuilderTool.shadow_length") }}</span>
                        <input
                            type="range"
                            min="0.5"
                            max="4"
                            step="0.25"
                            :value="sun.length"
                            @change="updateSun({ length: Number(($event.target as HTMLInputElement).value) })"
                        />
                    </div>
                </template>
                <div class="mb-row">
                    <button class="mb-small" @click="resetExplored">
                        <font-awesome-icon icon="rotate-left" />
                        {{ t("game.ui.tools.MapBuilderTool.reset_explored") }}
                    </button>
                </div>
            </template>

            <div class="mb-hint">{{ t(`game.ui.tools.MapBuilderTool.${state.mode}_hint`) }}</div>

            <div class="mb-status" :class="{ 'mb-status-editing': state.editing }">
                <template v-if="state.editing">
                    {{ t("game.ui.tools.MapBuilderTool.editing") }}
                    <template v-if="state.hasUnpublishedChanges">
                        {{ t("game.ui.tools.MapBuilderTool.unpublished") }}
                    </template>
                </template>
                <template v-else>{{ t("game.ui.tools.MapBuilderTool.published") }}</template>
            </div>

            <div class="mb-actions">
                <button
                    class="mb-primary"
                    :disabled="state.baking || (!state.editing && !state.hasUnpublishedChanges)"
                    @click="bake"
                >
                    <font-awesome-icon icon="check-circle" />
                    {{
                        state.baking ? t("game.ui.tools.MapBuilderTool.baking") : t("game.ui.tools.MapBuilderTool.bake")
                    }}
                </button>
                <button v-if="!state.editing" @click="edit">
                    <font-awesome-icon icon="pencil-alt" />
                    {{ t("game.ui.tools.MapBuilderTool.edit") }}
                </button>
                <button v-else :disabled="!state.hasUnpublishedChanges" @click="discard">
                    <font-awesome-icon icon="rotate-left" />
                    {{ t("game.ui.tools.MapBuilderTool.discard") }}
                </button>
                <button :title="t('game.ui.tools.MapBuilderTool.preview_hint')" @click="previewAsPlayer">
                    <font-awesome-icon icon="eye" />
                    {{ t("game.ui.tools.MapBuilderTool.preview") }}
                </button>
            </div>

            <div class="mb-footer">
                <span>{{ t("game.ui.tools.MapBuilderTool.cells", { count: state.cellCount }) }}</span>
                <span class="mb-shortcuts">{{ t("game.ui.tools.MapBuilderTool.shortcuts") }}</span>
            </div>

            <div v-if="isDev" class="mb-dev">
                <label>
                    <input v-model="state.showTimings" type="checkbox" />
                    {{ t("game.ui.tools.MapBuilderTool.timings") }}
                </label>
                <button class="mb-small" @click="fillTest">{{ t("game.ui.tools.MapBuilderTool.fill_test") }}</button>
                <div v-if="state.showTimings" class="mb-timings">
                    trace {{ state.timings.trace.toFixed(1) }} ms · diff {{ state.timings.diff.toFixed(1) }} ms · sync
                    {{ state.timings.sync.toFixed(1) }} ms · vision {{ state.timings.vision.toFixed(1) }} ms
                </div>
            </div>
        </template>
    </div>
</template>

<style scoped lang="scss">
.map-builder {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    max-width: 26rem;
}

button {
    border: solid 1px #82c8a0;
    background-color: white;
    border-radius: 6px;
    padding: 0.3rem 0.6rem;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;

    &:hover:not(:disabled) {
        background-color: #e7f5ec;
    }

    &:disabled {
        opacity: 0.5;
        cursor: not-allowed;
    }
}

.mb-modes {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
}

.mb-mode-active {
    background-color: #82c8a0 !important;
    color: white;
}

.mb-row {
    display: flex;
    align-items: center;
    gap: 0.4rem;
}

.mb-small {
    padding: 0.15rem 0.5rem;
}

.mb-number {
    width: 4rem !important;
}

.mb-toggle {
    // Override the app's global label grid styling
    display: flex !important;
    justify-content: flex-start;
    align-items: center;
    gap: 0.4rem;
    font-size: 0.9em;
    text-align: left;

    input {
        // A global style makes inputs full width
        width: auto !important;
        flex: none;
        margin: 0;
    }

    span {
        flex: 1;
    }
}

.mb-disabled {
    opacity: 0.5;
}

.mb-slider {
    font-size: 0.9em;

    span {
        min-width: 8.5rem;
    }

    input {
        width: auto !important;
        flex: 1;
    }
}

.mb-hint {
    font-size: 0.9em;
    color: #444;
}

.mb-status {
    font-size: 0.9em;
    padding: 0.3rem 0.5rem;
    border-radius: 6px;
    background-color: #e7f5ec;

    &.mb-status-editing {
        background-color: #fff3d6;
    }
}

.mb-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
}

.mb-primary {
    background-color: #82c8a0;
    color: white;
    font-weight: bold;

    &:hover:not(:disabled) {
        background-color: #6bb38a;
    }
}

.mb-footer {
    display: flex;
    flex-direction: column;
    font-size: 0.8em;
    color: #666;
}

.mb-dev {
    border-top: dashed 1px #ccc;
    padding-top: 0.3rem;
    font-size: 0.8em;
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    align-items: center;
}

.mb-timings {
    width: 100%;
    font-family: monospace;
}
</style>
