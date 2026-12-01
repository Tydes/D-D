<script setup lang="ts">
// Map Builder rooms: list and editor. Clicking a room on the map (Map Builder, Rooms mode) selects it here.
import { computed, onMounted } from "vue";
import { useI18n } from "vue-i18n";

import { mapBuilderSystem } from "../../../mapBuilder";
import type { RoomInfo } from "../../../mapBuilder/grid";
import { MARKER_TYPES, currentMarkers, loadMarkerHashes, markerHashes } from "../../../mapBuilder/markers";
import type { MarkerType } from "../../../mapBuilder/markers";
import { roomViews } from "../../../mapBuilder/rooms";
import type { RoomView } from "../../../mapBuilder/rooms";
import { builtInPropSrc } from "../../../mapBuilder/stampPlacement";
import { floorState } from "../../../systems/floors/state";
import { mapBuilderTool } from "../../../tools/variants/mapBuilder";

const { t } = useI18n();
const state = mapBuilderTool.state;
const floorName = computed(() => floorState.currentFloor.value?.name);

onMounted(() => void loadMarkerHashes());

const rooms = computed<RoomView[]>(() => {
    void state.settingsVersion;
    void state.draftVersion;
    const name = floorName.value;
    const grid = name === undefined ? undefined : mapBuilderSystem.peekGrid(name);
    return grid === undefined ? [] : roomViews(grid.draft, grid.settings.rooms);
});
const selectedRoom = computed(() => rooms.value.find((r) => r.anchor === state.selectedRoom));

let saveTimer: number | undefined;
function updateRoom(anchor: string, change: Partial<RoomInfo>): void {
    const name = floorName.value;
    if (name === undefined) return;
    // Store every room that has details, plus this one; anchors follow the current room shapes
    const list: RoomInfo[] = rooms.value.map((r) => (r.anchor === anchor ? { ...r.info, ...change } : r.info));
    const keep = list.filter(
        (r) =>
            r.name !== "" ||
            r.description !== "" ||
            r.notes !== "" ||
            r.encounter !== "" ||
            r.show ||
            r.number !== null,
    );
    // Show the change straight away, save once typing pauses
    mapBuilderSystem.setSettings(name, { rooms: keep }, false);
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => mapBuilderSystem.setSettings(name, { rooms: keep }), 600);
}

function onRoomText(field: "name" | "description" | "notes" | "encounter", event: Event): void {
    if (selectedRoom.value === undefined) return;
    updateRoom(selectedRoom.value.anchor, { [field]: (event.target as HTMLInputElement).value });
}

function onRoomNumber(event: Event): void {
    if (selectedRoom.value === undefined) return;
    const raw = (event.target as HTMLInputElement).value.trim();
    const n = Number.parseInt(raw, 10);
    updateRoom(selectedRoom.value.anchor, {
        number: raw === "" || Number.isNaN(n) ? null : Math.max(0, Math.min(9999, n)),
    });
}

function selectRoom(anchor: string): void {
    state.selectedRoom = anchor;
    mapBuilderTool.invalidate();
}

function markerSrc(type: MarkerType): string {
    return builtInPropSrc(`marker-${type}`);
}

const roomMarkers = computed(() => {
    void state.markersVersion;
    void markerHashes.size;
    const room = selectedRoom.value;
    if (room === undefined) return [];
    const cells = new Set(room.cells.map(([x, y]) => `${x},${y}`));
    const counts = new Map<MarkerType, number>();
    for (const m of currentMarkers()) {
        if (cells.has(`${m.cell[0]},${m.cell[1]}`)) counts.set(m.type, (counts.get(m.type) ?? 0) + 1);
    }
    return MARKER_TYPES.filter((m) => counts.has(m)).map((m) => ({ type: m, count: counts.get(m)! }));
});
</script>

<template>
    <div class="rooms-panel">
        <p class="sb-hint">{{ t("game.ui.tools.MapBuilderTool.rooms_hint") }}</p>
        <p v-if="rooms.length === 0" class="sb-hint">{{ t("game.ui.tools.MapBuilderTool.rooms_none") }}</p>
        <ul v-else class="room-list">
            <li v-for="room of rooms" :key="room.anchor">
                <button :class="{ active: room.anchor === state.selectedRoom }" @click="selectRoom(room.anchor)">
                    <span class="room-number">{{ room.number }}</span>
                    <span class="room-name">{{
                        room.info.name || t("game.ui.tools.MapBuilderTool.room_unnamed")
                    }}</span>
                    <font-awesome-icon
                        v-if="room.info.show"
                        icon="eye"
                        :title="t('game.ui.tools.MapBuilderTool.room_shown')"
                    />
                </button>
            </li>
        </ul>
        <div v-if="selectedRoom" :key="selectedRoom.anchor" class="room-editor">
            <div class="room-row">
                <label class="room-no">
                    {{ t("game.ui.tools.MapBuilderTool.room_number") }}
                    <input
                        type="number"
                        min="0"
                        max="9999"
                        :value="selectedRoom.info.number ?? ''"
                        :placeholder="String(selectedRoom.number)"
                        @change="onRoomNumber"
                        @keydown.stop
                    />
                </label>
                <label class="room-grow">
                    {{ t("game.ui.tools.MapBuilderTool.room_name") }}
                    <input
                        type="text"
                        maxlength="80"
                        :value="selectedRoom.info.name"
                        @input="onRoomText('name', $event)"
                        @keydown.stop
                    />
                </label>
            </div>
            <label>
                {{ t("game.ui.tools.MapBuilderTool.room_description") }}
                <textarea
                    rows="3"
                    maxlength="4000"
                    :value="selectedRoom.info.description"
                    :placeholder="t('game.ui.tools.MapBuilderTool.room_description_hint')"
                    @input="onRoomText('description', $event)"
                    @keydown.stop
                ></textarea>
            </label>
            <label>
                {{ t("game.ui.tools.MapBuilderTool.room_notes") }}
                <textarea
                    rows="3"
                    maxlength="4000"
                    :value="selectedRoom.info.notes"
                    @input="onRoomText('notes', $event)"
                    @keydown.stop
                ></textarea>
            </label>
            <label>
                {{ t("game.ui.tools.MapBuilderTool.room_encounter") }}
                <textarea
                    rows="2"
                    maxlength="4000"
                    :value="selectedRoom.info.encounter"
                    @input="onRoomText('encounter', $event)"
                    @keydown.stop
                ></textarea>
            </label>
            <div v-if="roomMarkers.length > 0" class="room-markers">
                <span v-for="m of roomMarkers" :key="m.type">
                    <img :src="markerSrc(m.type)" alt="" />
                    {{ m.count }} {{ t(`game.ui.tools.MapBuilderTool.marker_${m.type}`) }}
                </span>
            </div>
            <label class="sb-check">
                <input
                    type="checkbox"
                    :checked="selectedRoom.info.show"
                    @change="updateRoom(selectedRoom.anchor, { show: ($event.target as HTMLInputElement).checked })"
                />
                {{ t("game.ui.tools.MapBuilderTool.room_show") }}
            </label>
        </div>
    </div>
</template>

<style scoped lang="scss">
.rooms-panel {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.room-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: 12rem;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;

    button {
        display: flex;
        align-items: center;
        gap: 8px;
        width: 100%;
        padding: 6px 8px;
        border: none;
        border-radius: 6px;
        background: transparent;
        color: var(--pa-text);
        font: inherit;
        text-align: left;
        cursor: pointer;

        &:hover {
            background-color: var(--pa-panel-2);
        }

        &.active {
            background-color: var(--pa-selected);
            color: var(--pa-primary);
            font-weight: 600;
        }
    }
}

.room-number {
    min-width: 1.6em;
    font-weight: 700;
}

.room-name {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.room-editor {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-top: 8px;
    border-top: solid 1px var(--pa-border);

    label {
        display: flex !important;
        flex-direction: column;
        align-items: stretch;
        gap: 3px;
        font-size: 12px;
        color: var(--pa-muted);
    }
}

.room-row {
    display: flex;
    gap: 8px;
}

.room-no input {
    width: 4.5rem !important;
}

.room-grow {
    flex: 1;
}

.room-markers {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 10px;
    font-size: 12px;

    span {
        display: flex;
        align-items: center;
        gap: 4px;
    }

    img {
        width: 18px;
        height: 18px;
    }
}
</style>
