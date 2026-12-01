<script setup lang="ts">
// The settings you change most during a session, with a way into the full Settings window.
import { computed } from "vue";
import { useI18n } from "vue-i18n";

import { floorSystem } from "../../../systems/floors";
import { gameState } from "../../../systems/game/state";
import { locationSettingsState } from "../../../systems/settings/location/state";
import { uiSystem } from "../../../systems/ui";
import { useClientSettings } from "../../settings/client/useClientSettings";
import { useLocationSettings } from "../../settings/location/useLocationSettings";
import ShellIcon from "../ShellIcon.vue";

const { t } = useI18n();

const isDm = computed(() => gameState.reactive.isDm);
// This location's own value (falls back to the room-wide setting)
const location = computed(() => locationSettingsState.reactive.activeLocation);
const useGrid = useLocationSettings("useGrid", location);
const fowOpacity = useLocationSettings("fowOpacity", location);
const gridColour = useClientSettings("gridColour");

// DM: see everything, or only what the selected tokens can see (when line of sight is on)
const hasLos = computed(() => locationSettingsState.reactive.fowLos.value);
const losOn = computed({
    get: () => !locationSettingsState.reactive.losOverwritten,
    set(value: boolean) {
        locationSettingsState.mutableReactive.losOverwritten = !value;
        floorSystem.invalidateLightAllFloors();
    },
});

// Grid opacity is the alpha of your grid colour (a personal setting)
function parseRgba(colour: string): [number, number, number, number] {
    const m = /rgba?\(([^)]+)\)/.exec(colour);
    if (m === null) return [0, 0, 0, 1];
    const parts = m[1]!.split(",").map((p) => Number.parseFloat(p.trim()));
    return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 1];
}
const gridOpacity = computed({
    get: () => Math.round(parseRgba(gridColour.value ?? "rgba(0,0,0,1)")[3] * 100),
    set(value: number) {
        const [r, g, b] = parseRgba(gridColour.value ?? "rgba(0,0,0,1)");
        gridColour.value = `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(100, value)) / 100})`;
    },
});
const fogPercent = computed({
    get: () => Math.round((fowOpacity.value ?? 0.3) * 100),
    set: (value: number) => (fowOpacity.value = Math.max(0, Math.min(100, value)) / 100),
});
</script>

<template>
    <div class="quick-panel">
        <label v-if="isDm" class="sb-check">
            <input v-model="useGrid" type="checkbox" />
            {{ t("game.ui.shell.sidebar.grid_show") }}
        </label>
        <label class="sb-slider">
            <span>{{ t("game.ui.shell.sidebar.grid_opacity") }}</span>
            <input v-model.number="gridOpacity" type="range" min="0" max="100" step="5" />
            <span class="sb-value">{{ gridOpacity }}%</span>
        </label>
        <label v-if="isDm" class="sb-slider" :title="t('game.ui.shell.sidebar.fog_opacity_hint')">
            <span>{{ t("game.ui.shell.sidebar.fog_opacity") }}</span>
            <input v-model.number="fogPercent" type="range" min="0" max="100" step="5" />
            <span class="sb-value">{{ fogPercent }}%</span>
        </label>
        <label v-if="isDm && hasLos" class="sb-check" :title="t('game.ui.shell.sidebar.dm_los_hint')">
            <input v-model="losOn" type="checkbox" />
            {{ t("game.ui.shell.sidebar.dm_los") }}
        </label>
        <button class="sb-button" @click="uiSystem.showClientSettings(true)">
            <ShellIcon name="settings" :size="15" />
            {{ t("game.ui.shell.sidebar.all_settings") }}
        </button>
    </div>
</template>

<style scoped lang="scss">
.quick-panel {
    display: flex;
    flex-direction: column;
    gap: 12px;
}
</style>
