<script setup lang="ts">
// DM markers: pick one to place (Map Builder, Markers mode), and a list of the markers on this floor.
import { computed, onMounted } from "vue";
import { useI18n } from "vue-i18n";

import { SyncMode } from "../../../../core/models/types";
import { mapBuilderSystem } from "../../../mapBuilder";
import { MARKER_TYPES, currentMarkers, loadMarkerHashes, markerHashes } from "../../../mapBuilder/markers";
import type { MarkerType } from "../../../mapBuilder/markers";
import { roomAt, roomViews } from "../../../mapBuilder/rooms";
import { builtInPropSrc } from "../../../mapBuilder/stampPlacement";
import { setCenterPosition } from "../../../position";
import { deleteShapes } from "../../../shapes/utils";
import { floorState } from "../../../systems/floors/state";
import { selectedSystem } from "../../../systems/selected";
import { selectedState } from "../../../systems/selected/state";
import { mapBuilderTool } from "../../../tools/variants/mapBuilder";

const { t } = useI18n();
const state = mapBuilderTool.state;

onMounted(() => void loadMarkerHashes());

function markerSrc(type: MarkerType): string {
    return builtInPropSrc(`marker-${type}`);
}

const markers = computed(() => {
    void state.markersVersion;
    void markerHashes.size;
    void floorState.currentFloor.value;
    const name = floorState.currentFloor.value?.name;
    const grid = name === undefined ? undefined : mapBuilderSystem.peekGrid(name);
    const views = grid === undefined ? [] : roomViews(grid.draft, grid.settings.rooms);
    return currentMarkers().map((m) => {
        const room = roomAt(views, m.cell[0], m.cell[1]);
        return { ...m, room: room === undefined ? undefined : room.info.name || `#${room.number}` };
    });
});

function goTo(id: (typeof markers.value)[number]): void {
    selectedSystem.set(id.shape.id);
    setCenterPosition(id.shape.center);
}

function remove(id: (typeof markers.value)[number]): void {
    deleteShapes([id.shape], SyncMode.FULL_SYNC);
    state.markersVersion++;
}
</script>

<template>
    <div class="markers-panel">
        <p class="sb-hint">{{ t("game.ui.tools.MapBuilderTool.markers_hint") }}</p>
        <div class="marker-palette">
            <button
                v-for="type of MARKER_TYPES"
                :key="type"
                :class="{ active: state.markerType === type }"
                @click="state.markerType = type"
            >
                <img :src="markerSrc(type)" alt="" />
                <span>{{ t(`game.ui.tools.MapBuilderTool.marker_${type}`) }}</span>
            </button>
        </div>
        <div class="sb-heading">{{ t("game.ui.shell.sidebar.markers_on_floor", { n: markers.length }) }}</div>
        <ul class="marker-list">
            <li v-for="m of markers" :key="m.shape.id" :class="{ active: selectedState.reactive.focus === m.shape.id }">
                <button class="marker-go" @click="goTo(m)">
                    <img :src="markerSrc(m.type)" alt="" />
                    <span>{{ t(`game.ui.tools.MapBuilderTool.marker_${m.type}`) }}</span>
                    <span v-if="m.room" class="marker-room">{{ m.room }}</span>
                </button>
                <button class="marker-remove" :title="t('game.ui.shell.sidebar.remove_marker')" @click="remove(m)">
                    ×
                </button>
            </li>
        </ul>
    </div>
</template>

<style scoped lang="scss">
.markers-panel {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

button {
    font: inherit;
    color: var(--pa-text);
    cursor: pointer;
}

.marker-palette {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 4px;

    button {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 3px;
        padding: 6px 2px;
        border: solid 1px transparent;
        border-radius: 8px;
        background-color: var(--pa-panel-2);
        font-size: 11px;

        &:hover {
            border-color: var(--pa-border);
        }

        &.active {
            border-color: var(--pa-primary);
            background-color: var(--pa-selected);
        }
    }

    img {
        width: 30px;
        height: 30px;
    }
}

.marker-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;

    li {
        display: flex;
        align-items: center;
        border-radius: 6px;

        &:hover {
            background-color: var(--pa-panel-2);
        }

        &.active {
            background-color: var(--pa-selected);
        }
    }

    img {
        width: 20px;
        height: 20px;
    }
}

.marker-go {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 1;
    padding: 5px 8px;
    border: none;
    background: transparent;
    text-align: left;
}

.marker-room {
    margin-left: auto;
    color: var(--pa-muted);
    font-size: 12px;
}

.marker-remove {
    width: 28px;
    height: 28px;
    border: none;
    background: transparent;
    color: var(--pa-muted);
    font-size: 16px;

    &:hover {
        color: #e5675a;
    }
}
</style>
