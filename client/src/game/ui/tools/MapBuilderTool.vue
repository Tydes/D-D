<script setup lang="ts">
import { computed, watch } from "vue";
import { onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";

import { assetState } from "../../../assets/state";
import { getImageSrcFromHash } from "../../../assets/utils";
import { l2g } from "../../../core/conversions";
import { toLP } from "../../../core/geometry";
import { GridType } from "../../../core/grid";
import { useModal } from "../../../core/plugins/modals/plugin";
import { mapBuilderSystem } from "../../mapBuilder";
import { DUNGEON_AREA, generateDungeon } from "../../mapBuilder/generator";
import type { DungeonSize } from "../../mapBuilder/generator";
import { DEFAULT_SUN, DEFAULT_WALLS, MAP_SIZE_PRESETS, insideMap, parseCell } from "../../mapBuilder/grid";
import type { CellChange, EdgeChange, MapSize, RoomInfo, SunSettings, WallSettings } from "../../mapBuilder/grid";
import { MARKER_TYPES, currentMarkers, loadMarkerHashes, markerHashes } from "../../mapBuilder/markers";
import type { MarkerType } from "../../mapBuilder/markers";
import { roomViews } from "../../mapBuilder/rooms";
import type { RoomView } from "../../mapBuilder/rooms";
import {
    alignProps,
    clearSelection,
    copySelection,
    cutSelection,
    deleteSelection,
    duplicateSelection,
    selectionToPrefab,
    setMirrorAxes,
    startPaste,
} from "../../mapBuilder/selection";
import type { Alignment } from "../../mapBuilder/selection";
import {
    builtInPropSrc,
    loadCustomStamps,
    loadTemplates,
    prefabThumbnail,
    saveCustomStamps,
    saveTemplates,
} from "../../mapBuilder/stampPlacement";
import { PREFABS, PROPS } from "../../mapBuilder/stamps";
import type { CustomStamp } from "../../mapBuilder/stamps";
import { selection as selectedSquares } from "../../mapBuilder/state";
import type { LightPreset, MapBuilderMode } from "../../mapBuilder/state";
import type { StampSelection } from "../../mapBuilder/state";
import { BACKGROUND_STYLES, FLOOR_STYLES, WALL_STYLES, swatch } from "../../mapBuilder/textures";
import type { BackgroundStyle, WallWidth } from "../../mapBuilder/textures";
import { CELL } from "../../mapBuilder/walls";
import { ToolName } from "../../models/tools";
import { pickAsset } from "../../systems/assets/ui";
import { floorSystem } from "../../systems/floors";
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
    { value: "style", icon: "palette", key: "S" },
    { value: "stamp", icon: "stamp", key: "T" },
    { value: "rooms", icon: "book", key: "N" },
    { value: "markers", icon: "map-location-dot", key: "M" },
    { value: "select", icon: "cut", key: "V" },
    { value: "stairs", icon: "dungeon", key: "U" },
];

// ---- Stamp panel

type StampTab = "room" | "building" | "prop" | "custom" | "template" | "generate";
const stampTab = ref<StampTab>("room");
const stampTabs: StampTab[] = ["room", "building", "prop", "custom", "template", "generate"];
const newStampW = ref(1);
const newStampH = ref(1);
const newStampBlocks = ref(false);

onMounted(() => {
    state.customStamps = loadCustomStamps();
    state.templates = loadTemplates();
});

function selectStamp(selection: StampSelection): void {
    state.stamp = selection;
    mapBuilderTool.updateStampGhost();
}

function clampStampSize(v: number): number {
    return Math.min(10, Math.max(1, Math.round(v) || 1));
}

async function addCustomStamp(): Promise<void> {
    const assetId = await pickAsset();
    if (assetId === null) return;
    const info = assetState.raw.entryIdMap.get(assetId);
    if (info?.asset === null || info?.asset === undefined) return;
    const stamp: CustomStamp = {
        name: info.name,
        assetId: info.asset.id,
        fileHash: info.asset.fileHash,
        w: clampStampSize(newStampW.value),
        h: clampStampSize(newStampH.value),
        blocks: newStampBlocks.value,
    };
    state.customStamps = [...state.customStamps.filter((s) => s.fileHash !== stamp.fileHash), stamp];
    saveCustomStamps(state.customStamps);
    selectStamp({ kind: "custom", id: stamp.fileHash });
}

function removeCustomStamp(hash: string): void {
    state.customStamps = state.customStamps.filter((s) => s.fileHash !== hash);
    saveCustomStamps(state.customStamps);
}

// ---- Style panel: background and walls (stored per floor, applied straight away)

const floorSettings = computed(() => {
    void state.settingsVersion;
    const name = floorName.value;
    return name === undefined ? undefined : mapBuilderSystem.peekGrid(name)?.settings;
});
const background = computed<BackgroundStyle>(() => floorSettings.value?.background ?? "none");
const walls = computed<WallSettings>(() => ({ ...DEFAULT_WALLS, ...floorSettings.value?.walls }));

function setBackground(style: BackgroundStyle): void {
    if (floorName.value === undefined) return;
    mapBuilderSystem.setSettings(floorName.value, { background: style });
}

function hexToRgb(hex: string): string {
    const n = Number.parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, 1)`;
}

/** Plain colour and uploaded images use the floor's normal background setting. */
function setBackgroundColour(event: Event): void {
    const floor = floorState.currentFloor.value;
    if (floor === undefined) return;
    setBackground("none");
    floorSystem.setFloorBackground({ id: floor.id }, hexToRgb((event.target as HTMLInputElement).value), true);
}

async function setBackgroundImage(): Promise<void> {
    const floor = floorState.currentFloor.value;
    if (floor === undefined) return;
    const fileHash = await pickImageHash();
    if (fileHash === undefined) return;
    setBackground("none");
    floorSystem.setFloorBackground({ id: floor.id }, `pattern(${fileHash},0,0,1,1)`, true);
}

// ---- Rooms (per floor): details are DM-only unless "show to players" is ticked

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
    const grid = mapBuilderSystem.peekGrid(name);
    if (grid === undefined) return;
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

// ---- Markers (DM layer badges); the room editor lists the markers inside the room

watch(
    () => state.mode,
    (mode) => {
        if (mode === "markers" || mode === "rooms") void loadMarkerHashes();
    },
    { immediate: true },
);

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

// ---- Templates: save the selection, stamp it anywhere (kept in this browser)

async function saveSelectionAsTemplate(): Promise<void> {
    const name = floorName.value;
    if (name === undefined) return;
    const title = await modals.prompt(
        t("game.ui.tools.MapBuilderTool.template_name_question"),
        t("game.ui.tools.MapBuilderTool.template_save"),
    );
    if (title === undefined || title.trim() === "") return;
    const id = `tpl-${Date.now().toString(36)}`;
    const prefab = selectionToPrefab(mapBuilderSystem.getGrid(name).draft, selectedSquares, "template", id);
    if (prefab === undefined) return;
    prefab.name = title.trim().slice(0, 60);
    state.templates = [...state.templates, prefab];
    saveTemplates(state.templates);
    stampTab.value = "template";
}

function removeTemplate(id: string): void {
    state.templates = state.templates.filter((tpl) => tpl.id !== id);
    saveTemplates(state.templates);
}

// ---- Dungeon generator

const dungeonSize = ref<DungeonSize>("medium");
const dungeonSecrets = ref(true);
const generateMessage = ref("");
let lastSeed = 0;

async function generate(newSeed: boolean): Promise<void> {
    const name = floorName.value;
    if (name === undefined) return;
    if (newSeed || lastSeed === 0) lastSeed = Math.floor(Math.random() * 2 ** 31) + 1;
    const grid = mapBuilderSystem.getGrid(name);
    let area = grid.settings.size ?? null;
    if (area === null) {
        // No map size: a square around the middle of the screen
        const n = DUNGEON_AREA[dungeonSize.value];
        const c = l2g(toLP(window.innerWidth / 2, window.innerHeight / 2));
        area = { x: Math.round(c.x / CELL - n / 2), y: Math.round(c.y / CELL - n / 2), w: n, h: n };
    }
    const box = area;
    const inArea = [...grid.draft.cells.keys()].filter((k) => {
        const [x, y] = parseCell(k);
        return insideMap(box, x, y);
    });
    if (inArea.length > 0 && !newSeed) {
        const ok = await modals.confirm(
            t("game.ui.tools.MapBuilderTool.generate_replace_title"),
            t("game.ui.tools.MapBuilderTool.generate_replace_question", { count: inArea.length }),
        );
        if (ok !== true) return;
    }
    const dungeon = generateDungeon(box, {
        size: dungeonSize.value,
        roomStyle: state.floorStyle,
        corridorStyle: state.floorStyle === "plain" ? "stone" : "plain",
        secretRooms: dungeonSecrets.value,
        seed: lastSeed,
    });
    // Clear the area first (squares and any walls/doors inside it), then lay the dungeon over it: one undo step
    const cells = new Map<string, CellChange>();
    for (const k of inArea) {
        const [x, y] = parseCell(k);
        cells.set(k, [x, y, 0]);
    }
    for (const c of dungeon.cells) cells.set(`${c[0]},${c[1]}`, c);
    const edges = new Map<string, EdgeChange>();
    for (const key of grid.draft.edges.keys()) {
        const [xs, ys] = key.split(",");
        if (insideMap(box, Number(xs), Number(ys))) edges.set(key, [key, null]);
    }
    for (const e of dungeon.edges) edges.set(e[0], e);
    mapBuilderSystem.applyDraftChanges(name, [...cells.values()], [...edges.values()]);
    generateMessage.value = t("game.ui.tools.MapBuilderTool.generate_done", {
        rooms: dungeon.rooms,
        secrets: dungeon.secretRooms,
    });
}

// ---- Stairs and ladders between floors

const otherFloors = computed(() =>
    floorState.reactive.floors.filter((f) => f.name !== floorName.value).map((f) => f.name),
);
watch(
    otherFloors,
    (names) => {
        if (!names.includes(state.linkTarget)) state.linkTarget = names[0] ?? "";
    },
    { immediate: true },
);
const floorLinks = computed(() => {
    void state.settingsVersion;
    const name = floorName.value;
    return name === undefined ? [] : (mapBuilderSystem.peekGrid(name)?.settings.links ?? []);
});

// ---- Select mode and symmetry

function selectionAction(action: "copy" | "cut" | "paste" | "duplicate" | "delete" | "clear"): void {
    if (action === "copy") copySelection();
    else if (action === "cut") cutSelection();
    else if (action === "paste") startPaste();
    else if (action === "duplicate") void duplicateSelection().then(() => mapBuilderTool.invalidate());
    else if (action === "delete") deleteSelection();
    else clearSelection();
    mapBuilderTool.invalidate();
}

const alignMessage = ref("");
function align(how: Alignment): void {
    const n = alignProps(how);
    alignMessage.value = n === 0 ? t("game.ui.tools.MapBuilderTool.align_none") : "";
}

const MIRROR_MODES = ["paint", "rect", "erase", "wall", "corridor", "door", "window"];
function setMirror(mode: "off" | "x" | "y" | "both"): void {
    if (mode !== "off" && state.mirror === "off") {
        const centre = l2g(toLP(window.innerWidth / 2, window.innerHeight / 2));
        setMirrorAxes(centre.x, centre.y);
    }
    state.mirror = mode;
    mapBuilderTool.invalidate();
}

function selectRoom(anchor: string): void {
    state.selectedRoom = anchor;
    mapBuilderTool.invalidate();
}

// ---- Map size (per floor): limits painting, background and fog drawing to one area

type SizePreset = keyof typeof MAP_SIZE_PRESETS | "unlimited" | "custom";
const modals = useModal();

const mapSize = computed<MapSize | null>(() => floorSettings.value?.size ?? null);
const sizePreset = computed<SizePreset>(() => {
    const size = mapSize.value;
    if (size === null) return "unlimited";
    for (const [name, n] of Object.entries(MAP_SIZE_PRESETS)) {
        if (size.w === n && size.h === n) return name as SizePreset;
    }
    return "custom";
});
const customW = ref(40);
const customH = ref(30);

/** Painted squares (draft and published) as [x, y]. */
function paintedCells(): [number, number][] {
    const grid = floorName.value === undefined ? undefined : mapBuilderSystem.peekGrid(floorName.value);
    if (grid === undefined) return [];
    const keys = new Set([...grid.draft.cells.keys(), ...grid.published.cells.keys()]);
    return [...keys].map((k) => parseCell(k));
}

/** Keep the current corner; for a first size, centre it on what's already painted. */
function placeSize(w: number, h: number): MapSize {
    const current = mapSize.value;
    if (current !== null) return { x: current.x, y: current.y, w, h };
    const cells = paintedCells();
    if (cells.length === 0) return { x: 0, y: 0, w, h };
    const xs = cells.map(([x]) => x);
    const ys = cells.map(([, y]) => y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const bw = Math.max(...xs) - minX + 1;
    const bh = Math.max(...ys) - minY + 1;
    return { x: minX - Math.max(0, Math.floor((w - bw) / 2)), y: minY - Math.max(0, Math.floor((h - bh) / 2)), w, h };
}

async function applyMapSize(size: MapSize | null): Promise<void> {
    const name = floorName.value;
    if (name === undefined) return;
    if (size !== null) {
        const outside = paintedCells().filter(([x, y]) => !insideMap(size, x, y));
        if (outside.length > 0) {
            const ok = await modals.confirm(
                t("game.ui.tools.MapBuilderTool.map_size_shrink_title"),
                t("game.ui.tools.MapBuilderTool.map_size_shrink_question", { count: outside.length }),
            );
            if (ok !== true) return;
            // Erase them in the draft; players keep the old map until you bake
            mapBuilderSystem.applyDraftChanges(
                name,
                outside.map(([x, y]) => [x, y, 0] as CellChange),
                [],
            );
        }
    }
    mapBuilderSystem.setSettings(name, { size });
}

function setSizePreset(preset: SizePreset): void {
    if (preset === "unlimited") void applyMapSize(null);
    else if (preset === "custom") {
        customW.value = mapSize.value?.w ?? 40;
        customH.value = mapSize.value?.h ?? 30;
        void applyMapSize(placeSize(customW.value, customH.value));
    } else void applyMapSize(placeSize(MAP_SIZE_PRESETS[preset], MAP_SIZE_PRESETS[preset]));
}

function applyCustomSize(): void {
    const w = Math.max(5, Math.min(500, Math.round(customW.value)));
    const h = Math.max(5, Math.min(500, Math.round(customH.value)));
    void applyMapSize(placeSize(w, h));
}

function setWalls(change: Partial<WallSettings>): void {
    if (floorName.value === undefined) return;
    mapBuilderSystem.setSettings(floorName.value, { walls: { ...walls.value, ...change } });
}

async function setWallImage(): Promise<void> {
    const fileHash = await pickImageHash();
    if (fileHash === undefined) return;
    setWalls({ style: "image", image: fileHash, width: walls.value.width === "thin" ? "medium" : walls.value.width });
}

async function pickImageHash(): Promise<string | undefined> {
    const assetId = await pickAsset();
    if (assetId === null) return undefined;
    const info = assetState.raw.entryIdMap.get(assetId);
    return info?.asset?.fileHash ?? undefined;
}

const wallWidths: WallWidth[] = ["thin", "medium", "thick"];
const paintModes = new Set<MapBuilderMode>(["paint", "rect", "corridor"]);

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

            <div v-if="paintModes.has(state.mode)" class="mb-row mb-swatches">
                <button
                    v-for="style of FLOOR_STYLES"
                    :key="style"
                    class="mb-swatch"
                    :class="{ 'mb-swatch-active': state.floorStyle === style }"
                    :title="t(`game.ui.tools.MapBuilderTool.floor_${style}`)"
                    @click="state.floorStyle = style"
                >
                    <img :src="swatch('floor', style)" alt="" />
                    <span>{{ t(`game.ui.tools.MapBuilderTool.floor_${style}`) }}</span>
                </button>
            </div>

            <template v-if="state.mode === 'stamp'">
                <div v-if="state.stamp.kind === 'clipboard'" class="mb-status mb-status-editing">
                    {{ t("game.ui.tools.MapBuilderTool.stamp_clipboard") }}
                </div>
                <div class="mb-row">
                    <button
                        v-for="tab of stampTabs"
                        :key="tab"
                        class="mb-small"
                        :class="{ 'mb-mode-active': stampTab === tab }"
                        @click="stampTab = tab"
                    >
                        {{ t(`game.ui.tools.MapBuilderTool.stamps_${tab}`) }}
                    </button>
                </div>
                <div class="mb-row mb-swatches mb-stamps">
                    <template v-if="stampTab === 'room' || stampTab === 'building'">
                        <button
                            v-for="prefab of PREFABS.filter((p) => p.kind === stampTab)"
                            :key="prefab.id"
                            class="mb-swatch"
                            :class="{
                                'mb-swatch-active': state.stamp.kind === stampTab && state.stamp.id === prefab.id,
                            }"
                            @click="selectStamp({ kind: stampTab, id: prefab.id })"
                        >
                            <img :src="prefabThumbnail(prefab.id)" alt="" />
                            <span>{{ t(`game.ui.tools.MapBuilderTool.stamp_${prefab.id}`) }}</span>
                        </button>
                    </template>
                    <template v-else-if="stampTab === 'prop'">
                        <button
                            v-for="prop of PROPS"
                            :key="prop.id"
                            class="mb-swatch"
                            :class="{ 'mb-swatch-active': state.stamp.kind === 'prop' && state.stamp.id === prop.id }"
                            @click="selectStamp({ kind: 'prop', id: prop.id })"
                        >
                            <img :src="builtInPropSrc(prop.id)" alt="" class="mb-prop-img" />
                            <span>{{ t(`game.ui.tools.MapBuilderTool.prop_${prop.id}`) }}</span>
                        </button>
                    </template>
                    <template v-else-if="stampTab === 'template'">
                        <div v-if="state.templates.length === 0" class="mb-hint">
                            {{ t("game.ui.tools.MapBuilderTool.templates_none") }}
                        </div>
                        <div v-for="tpl of state.templates" :key="tpl.id" class="mb-custom">
                            <button
                                class="mb-swatch"
                                :class="{
                                    'mb-swatch-active': state.stamp.kind === 'template' && state.stamp.id === tpl.id,
                                }"
                                :title="`${tpl.name} (${tpl.w}×${tpl.h})`"
                                @click="selectStamp({ kind: 'template', id: tpl.id })"
                            >
                                <img :src="prefabThumbnail(tpl.id, tpl)" alt="" />
                                <span>{{ tpl.name }}</span>
                            </button>
                            <button
                                class="mb-remove"
                                :title="t('game.ui.tools.MapBuilderTool.template_remove')"
                                @click="removeTemplate(tpl.id)"
                            >
                                ×
                            </button>
                        </div>
                    </template>
                    <template v-else-if="stampTab === 'generate'">
                        <div class="mb-generate">
                            <div class="mb-row">
                                <button
                                    v-for="size of ['small', 'medium', 'large'] as const"
                                    :key="size"
                                    class="mb-small"
                                    :class="{ 'mb-mode-active': dungeonSize === size }"
                                    @click="dungeonSize = size"
                                >
                                    {{ t(`game.ui.tools.MapBuilderTool.map_size_${size}`) }}
                                </button>
                            </div>
                            <label class="mb-check">
                                <input v-model="dungeonSecrets" type="checkbox" />
                                {{ t("game.ui.tools.MapBuilderTool.generate_secrets") }}
                            </label>
                            <div class="mb-hint">{{ t("game.ui.tools.MapBuilderTool.generate_hint") }}</div>
                            <div class="mb-row">
                                <button class="mb-primary" @click="generate(false)">
                                    {{ t("game.ui.tools.MapBuilderTool.generate") }}
                                </button>
                                <button class="mb-small" @click="generate(true)">
                                    {{ t("game.ui.tools.MapBuilderTool.generate_again") }}
                                </button>
                            </div>
                            <div v-if="generateMessage" class="mb-hint">{{ generateMessage }}</div>
                        </div>
                    </template>
                    <template v-else>
                        <div v-for="stamp of state.customStamps" :key="stamp.fileHash" class="mb-custom">
                            <button
                                class="mb-swatch"
                                :class="{
                                    'mb-swatch-active':
                                        state.stamp.kind === 'custom' && state.stamp.id === stamp.fileHash,
                                }"
                                :title="`${stamp.name} (${stamp.w}×${stamp.h})`"
                                @click="selectStamp({ kind: 'custom', id: stamp.fileHash })"
                            >
                                <img :src="getImageSrcFromHash(stamp.fileHash)" alt="" class="mb-prop-img" />
                                <span>{{ stamp.name }}</span>
                            </button>
                            <button
                                class="mb-remove"
                                :title="t('game.ui.tools.MapBuilderTool.stamp_remove')"
                                @click="removeCustomStamp(stamp.fileHash)"
                            >
                                ×
                            </button>
                        </div>
                    </template>
                </div>
                <template v-if="stampTab === 'custom'">
                    <div class="mb-row mb-new-stamp">
                        <span>{{ t("game.ui.tools.MapBuilderTool.stamp_size") }}</span>
                        <input
                            v-model.number="newStampW"
                            type="number"
                            min="1"
                            max="10"
                            class="mb-number"
                            @keydown.stop
                        />
                        ×
                        <input
                            v-model.number="newStampH"
                            type="number"
                            min="1"
                            max="10"
                            class="mb-number"
                            @keydown.stop
                        />
                        <label class="mb-toggle">
                            <input v-model="newStampBlocks" type="checkbox" />
                            <span>{{ t("game.ui.tools.MapBuilderTool.stamp_blocks") }}</span>
                        </label>
                    </div>
                    <div class="mb-row">
                        <button class="mb-small" @click="addCustomStamp">
                            <font-awesome-icon icon="image" />
                            {{ t("game.ui.tools.MapBuilderTool.stamp_add") }}
                        </button>
                    </div>
                </template>
                <div class="mb-row">
                    <button
                        class="mb-small"
                        :title="t('game.ui.tools.MapBuilderTool.rotate_left')"
                        @click="mapBuilderTool.rotateStamp(-1)"
                    >
                        <font-awesome-icon icon="rotate-left" />
                    </button>
                    <button
                        class="mb-small"
                        :title="t('game.ui.tools.MapBuilderTool.rotate_right')"
                        @click="mapBuilderTool.rotateStamp(1)"
                    >
                        <font-awesome-icon icon="rotate-right" />
                    </button>
                    <span class="mb-hint">{{
                        t("game.ui.tools.MapBuilderTool.rotation", { deg: state.stampRotation * 90 })
                    }}</span>
                </div>
            </template>

            <div v-if="MIRROR_MODES.includes(state.mode)" class="mb-row mb-mirror">
                <span>{{ t("game.ui.tools.MapBuilderTool.mirror") }}</span>
                <button
                    v-for="m of ['off', 'x', 'y', 'both'] as const"
                    :key="m"
                    class="mb-small"
                    :class="{ 'mb-mode-active': state.mirror === m }"
                    :title="t(`game.ui.tools.MapBuilderTool.mirror_${m}_hint`)"
                    @click="setMirror(m)"
                >
                    {{ t(`game.ui.tools.MapBuilderTool.mirror_${m}`) }}
                </button>
            </div>

            <template v-if="state.mode === 'stairs'">
                <div v-if="otherFloors.length === 0" class="mb-hint">
                    {{ t("game.ui.tools.MapBuilderTool.stairs_no_floors") }}
                </div>
                <template v-else>
                    <div class="mb-row">
                        <span>{{ t("game.ui.tools.MapBuilderTool.stairs_to") }}</span>
                        <select v-model="state.linkTarget">
                            <option v-for="f of otherFloors" :key="f" :value="f">{{ f }}</option>
                        </select>
                    </div>
                    <div class="mb-row">
                        <button
                            class="mb-small"
                            :class="{ 'mb-mode-active': !state.linkLadder }"
                            @click="state.linkLadder = false"
                        >
                            {{ t("game.ui.tools.MapBuilderTool.stairs_stairs") }}
                        </button>
                        <button
                            class="mb-small"
                            :class="{ 'mb-mode-active': state.linkLadder }"
                            @click="state.linkLadder = true"
                        >
                            {{ t("game.ui.tools.MapBuilderTool.stairs_ladder") }}
                        </button>
                    </div>
                    <div class="mb-hint">
                        {{ t("game.ui.tools.MapBuilderTool.stairs_count", { n: floorLinks.length }) }}
                    </div>
                </template>
            </template>

            <template v-if="state.mode === 'select'">
                <div class="mb-hint">
                    {{
                        state.selectionSize === 0
                            ? t("game.ui.tools.MapBuilderTool.select_empty")
                            : t("game.ui.tools.MapBuilderTool.select_count", { n: state.selectionSize })
                    }}
                </div>
                <div class="mb-row mb-select-actions">
                    <button :disabled="state.selectionSize === 0" @click="selectionAction('copy')">
                        {{ t("game.ui.tools.MapBuilderTool.copy") }}
                    </button>
                    <button :disabled="state.selectionSize === 0" @click="selectionAction('cut')">
                        {{ t("game.ui.tools.MapBuilderTool.cut") }}
                    </button>
                    <button :disabled="!state.hasClipboard" @click="selectionAction('paste')">
                        {{ t("game.ui.tools.MapBuilderTool.paste") }}
                    </button>
                    <button :disabled="state.selectionSize === 0" @click="selectionAction('duplicate')">
                        {{ t("game.ui.tools.MapBuilderTool.duplicate") }}
                    </button>
                    <button :disabled="state.selectionSize === 0" @click="selectionAction('delete')">
                        {{ t("game.ui.tools.MapBuilderTool.delete") }}
                    </button>
                    <button :disabled="state.selectionSize === 0" @click="selectionAction('clear')">
                        {{ t("game.ui.tools.MapBuilderTool.deselect") }}
                    </button>
                </div>
                <div class="mb-row">
                    <button class="mb-small" :disabled="state.selectionSize === 0" @click="saveSelectionAsTemplate">
                        {{ t("game.ui.tools.MapBuilderTool.template_save") }}
                    </button>
                </div>
                <div class="mb-heading">{{ t("game.ui.tools.MapBuilderTool.align") }}</div>
                <div class="mb-row mb-select-actions">
                    <button
                        v-for="a of ['grid', 'left', 'centre-x', 'right', 'top', 'centre-y', 'bottom'] as const"
                        :key="a"
                        :disabled="state.selectionSize === 0"
                        @click="align(a)"
                    >
                        {{ t(`game.ui.tools.MapBuilderTool.align_${a.replace("-", "_")}`) }}
                    </button>
                </div>
                <div v-if="alignMessage" class="mb-hint">{{ alignMessage }}</div>
            </template>

            <template v-if="state.mode === 'markers'">
                <div class="mb-row mb-swatches">
                    <button
                        v-for="type of MARKER_TYPES"
                        :key="type"
                        class="mb-swatch"
                        :class="{ 'mb-swatch-active': state.markerType === type }"
                        @click="state.markerType = type"
                    >
                        <img :src="markerSrc(type)" alt="" />
                        <span>{{ t(`game.ui.tools.MapBuilderTool.marker_${type}`) }}</span>
                    </button>
                </div>
            </template>

            <template v-if="state.mode === 'rooms'">
                <div class="mb-hint">{{ t("game.ui.tools.MapBuilderTool.rooms_hint") }}</div>
                <div v-if="rooms.length === 0" class="mb-hint">{{ t("game.ui.tools.MapBuilderTool.rooms_none") }}</div>
                <ul v-else class="mb-room-list">
                    <li v-for="room of rooms" :key="room.anchor">
                        <button
                            :class="{ 'mb-mode-active': room.anchor === state.selectedRoom }"
                            @click="selectRoom(room.anchor)"
                        >
                            <span class="mb-room-number">{{ room.number }}</span>
                            <span class="mb-room-name">{{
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
                <div v-if="selectedRoom" :key="selectedRoom.anchor" class="mb-room-editor">
                    <div class="mb-room-row">
                        <label>
                            {{ t("game.ui.tools.MapBuilderTool.room_number") }}
                            <input
                                type="number"
                                min="0"
                                max="9999"
                                :value="selectedRoom.info.number ?? ''"
                                :placeholder="String(selectedRoom.number)"
                                @change="onRoomNumber"
                            />
                        </label>
                        <label class="mb-room-grow">
                            {{ t("game.ui.tools.MapBuilderTool.room_name") }}
                            <input
                                type="text"
                                maxlength="80"
                                :value="selectedRoom.info.name"
                                @input="onRoomText('name', $event)"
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
                        ></textarea>
                    </label>
                    <label>
                        {{ t("game.ui.tools.MapBuilderTool.room_notes") }}
                        <textarea
                            rows="3"
                            maxlength="4000"
                            :value="selectedRoom.info.notes"
                            @input="onRoomText('notes', $event)"
                        ></textarea>
                    </label>
                    <label>
                        {{ t("game.ui.tools.MapBuilderTool.room_encounter") }}
                        <textarea
                            rows="2"
                            maxlength="4000"
                            :value="selectedRoom.info.encounter"
                            @input="onRoomText('encounter', $event)"
                        ></textarea>
                    </label>
                    <div v-if="roomMarkers.length > 0" class="mb-room-markers">
                        <span
                            v-for="m of roomMarkers"
                            :key="m.type"
                            :title="t(`game.ui.tools.MapBuilderTool.marker_${m.type}`)"
                        >
                            <img :src="markerSrc(m.type)" alt="" />
                            {{ m.count }} {{ t(`game.ui.tools.MapBuilderTool.marker_${m.type}`) }}
                        </span>
                    </div>
                    <label class="mb-check">
                        <input
                            type="checkbox"
                            :checked="selectedRoom.info.show"
                            @change="
                                updateRoom(selectedRoom.anchor, { show: ($event.target as HTMLInputElement).checked })
                            "
                        />
                        {{ t("game.ui.tools.MapBuilderTool.room_show") }}
                    </label>
                </div>
            </template>

            <template v-if="state.mode === 'style'">
                <div class="mb-heading">{{ t("game.ui.tools.MapBuilderTool.map_size") }}</div>
                <div class="mb-row mb-size">
                    <button
                        v-for="preset of ['small', 'medium', 'large', 'custom', 'unlimited'] as const"
                        :key="preset"
                        :class="{ 'mb-mode-active': sizePreset === preset }"
                        :title="t(`game.ui.tools.MapBuilderTool.map_size_${preset}_hint`)"
                        @click="setSizePreset(preset)"
                    >
                        {{ t(`game.ui.tools.MapBuilderTool.map_size_${preset}`) }}
                    </button>
                </div>
                <div v-if="sizePreset === 'custom'" class="mb-row mb-custom-size">
                    <input
                        v-model.number="customW"
                        type="number"
                        min="5"
                        max="500"
                        :aria-label="t('game.ui.tools.MapBuilderTool.width')"
                    />
                    <span>×</span>
                    <input
                        v-model.number="customH"
                        type="number"
                        min="5"
                        max="500"
                        :aria-label="t('game.ui.tools.MapBuilderTool.height')"
                    />
                    <button class="mb-small" @click="applyCustomSize">
                        {{ t("game.ui.tools.MapBuilderTool.apply") }}
                    </button>
                </div>
                <div class="mb-hint">
                    {{
                        mapSize === null
                            ? t("game.ui.tools.MapBuilderTool.map_size_none")
                            : t("game.ui.tools.MapBuilderTool.map_size_current", { w: mapSize.w, h: mapSize.h })
                    }}
                </div>
                <div class="mb-heading">{{ t("game.ui.tools.MapBuilderTool.background") }}</div>
                <div class="mb-row mb-swatches">
                    <button
                        v-for="style of BACKGROUND_STYLES"
                        :key="style"
                        class="mb-swatch"
                        :class="{ 'mb-swatch-active': background === style }"
                        @click="setBackground(style)"
                    >
                        <img :src="swatch('background', style)" alt="" />
                        <span>{{ t(`game.ui.tools.MapBuilderTool.bg_${style}`) }}</span>
                    </button>
                </div>
                <div class="mb-row">
                    <label class="mb-colour">
                        <span>{{ t("game.ui.tools.MapBuilderTool.bg_colour") }}</span>
                        <input type="color" value="#ffffff" @change="setBackgroundColour" />
                    </label>
                    <button class="mb-small" @click="setBackgroundImage">
                        <font-awesome-icon icon="image" />
                        {{ t("game.ui.tools.MapBuilderTool.bg_image") }}
                    </button>
                </div>

                <div class="mb-heading">{{ t("game.ui.tools.MapBuilderTool.walls") }}</div>
                <div class="mb-row mb-swatches">
                    <button
                        v-for="style of WALL_STYLES.filter((s) => s !== 'image')"
                        :key="style"
                        class="mb-swatch"
                        :class="{ 'mb-swatch-active': walls.style === style }"
                        @click="
                            setWalls({
                                style,
                                width: style !== 'plain' && walls.width === 'thin' ? 'medium' : walls.width,
                            })
                        "
                    >
                        <img :src="swatch('wall', style)" alt="" />
                        <span>{{ t(`game.ui.tools.MapBuilderTool.wall_${style}`) }}</span>
                    </button>
                    <button
                        class="mb-swatch"
                        :class="{ 'mb-swatch-active': walls.style === 'image' }"
                        @click="setWallImage"
                    >
                        <font-awesome-icon icon="image" class="mb-swatch-icon" />
                        <span>{{ t("game.ui.tools.MapBuilderTool.wall_image") }}</span>
                    </button>
                </div>
                <div class="mb-row">
                    <span>{{ t("game.ui.tools.MapBuilderTool.wall_width") }}</span>
                    <button
                        v-for="w of wallWidths"
                        :key="w"
                        class="mb-small"
                        :class="{ 'mb-mode-active': walls.width === w }"
                        @click="setWalls({ width: w })"
                    >
                        {{ t(`game.ui.tools.MapBuilderTool.width_${w}`) }}
                    </button>
                </div>
            </template>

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
            <label v-if="state.mode === 'door'" class="mb-row mb-check">
                <input v-model="state.secretDoor" type="checkbox" />
                {{ t("game.ui.tools.MapBuilderTool.secret_door") }}
            </label>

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

            <div v-if="state.mode !== 'rooms'" class="mb-hint">
                {{ t(`game.ui.tools.MapBuilderTool.${state.mode}_hint`) }}
            </div>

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
    border: solid 1px var(--pa-border);
    background-color: var(--pa-panel-2);
    color: var(--pa-text);
    border-radius: 6px;
    padding: 0.3rem 0.6rem;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;

    &:hover:not(:disabled) {
        background-color: var(--pa-selected);
        border-color: var(--pa-primary);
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
    background-color: var(--pa-primary) !important;
    border-color: var(--pa-primary) !important;
    color: var(--pa-on-primary);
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

.mb-heading {
    font-weight: bold;
    font-size: 0.9em;
    margin-top: 0.2rem;
}

.mb-swatches {
    flex-wrap: wrap;
}

.mb-swatch {
    flex-direction: column;
    gap: 0.15rem;
    padding: 0.2rem;
    width: 4.2rem;
    font-size: 0.75em;

    img {
        width: 2.4rem;
        height: 2.4rem;
        border-radius: 4px;
        border: solid 1px var(--pa-border);
    }

    .mb-swatch-icon {
        width: 2.4rem;
        height: 2.4rem;
        padding: 0.4rem;
        box-sizing: border-box;
    }
}

.mb-swatch-active {
    border-width: 2px;
    border-color: var(--pa-primary);
    background-color: var(--pa-selected);
}

.mb-stamps {
    max-height: 15rem;
    overflow-y: auto;
}

.mb-prop-img {
    object-fit: contain;
    background-color: #efe8da;
}

.mb-custom {
    position: relative;

    .mb-remove {
        position: absolute;
        top: -0.3rem;
        right: -0.3rem;
        padding: 0 0.35rem;
        border-radius: 50%;
        font-size: 0.8em;
        line-height: 1.2;
    }
}

.mb-new-stamp {
    flex-wrap: wrap;
    font-size: 0.9em;
}

.mb-colour {
    display: flex !important;
    align-items: center;
    gap: 0.4rem;
    font-size: 0.9em;

    input {
        width: 2.4rem !important;
        height: 1.6rem;
        padding: 0;
    }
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

.mb-room-list {
    display: flex;
    flex-direction: column;
    gap: 3px;
    max-height: 9rem;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;

    button {
        display: flex;
        align-items: center;
        gap: 8px;
        width: 100%;
        padding: 4px 8px;
        text-align: left;
    }
}

.mb-room-number {
    min-width: 1.6em;
    font-weight: 700;
}

.mb-room-name {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.mb-room-editor {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 6px;

    label {
        display: flex !important;
        flex-direction: column;
        align-items: stretch;
        gap: 2px;
        font-size: 0.85em;
        color: var(--pa-muted);
    }

    textarea,
    input[type="text"],
    input[type="number"] {
        font: inherit;
        font-size: 1.1em;
        color: var(--pa-text);
    }

    textarea {
        resize: vertical;
    }

    .mb-check {
        flex-direction: row;
        align-items: center;
        gap: 6px;

        input {
            width: auto !important;
        }
    }
}

.mb-generate {
    display: flex;
    flex-direction: column;
    gap: 6px;
    width: 100%;
}

.mb-check {
    display: flex !important;
    align-items: center;
    gap: 6px;

    input {
        width: auto !important;
    }
}

.mb-select-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;

    button {
        padding: 4px 8px;
        font-size: 0.85em;
    }
}

.mb-mirror {
    display: flex;
    align-items: center;
    gap: 4px;
}

.mb-room-markers {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 10px;
    font-size: 0.85em;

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

.mb-room-row {
    display: flex;
    gap: 6px;

    input[type="number"] {
        width: 4.5rem !important;
    }
}

.mb-room-grow {
    flex: 1;
}

.mb-size {
    display: grid;
    grid-template-columns: repeat(5, auto);
    gap: 4px;

    button {
        padding: 4px 6px;
        font-size: 0.85em;
    }
}

.mb-custom-size {
    display: flex;
    align-items: center;
    gap: 6px;

    input {
        width: 4.5rem !important;
    }
}

.mb-hint {
    font-size: 0.9em;
    color: var(--pa-muted);
}

.mb-status {
    font-size: 0.9em;
    padding: 0.3rem 0.5rem;
    border-radius: 6px;
    background-color: var(--pa-selected);

    &.mb-status-editing {
        background-color: var(--pa-warning-bg);
    }
}

.mb-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
}

.mb-primary {
    background-color: var(--pa-primary);
    border-color: var(--pa-primary);
    color: var(--pa-on-primary);
    font-weight: bold;

    &:hover:not(:disabled) {
        background-color: var(--pa-primary-hover);
    }
}

.mb-footer {
    display: flex;
    flex-direction: column;
    font-size: 0.8em;
    color: var(--pa-muted);
}

.mb-dev {
    border-top: dashed 1px var(--pa-border);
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
