<script setup lang="ts">
// A small overview of the current floor: rooms, tokens and the part you're looking at. Click to go there.
// The DM sees the whole floor; players only see the squares they've explored and their own tokens.
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";

import { l2g } from "../../../core/conversions";
import { toGP, toLP } from "../../../core/geometry";
import { getAllShapes } from "../../id";
import { parseCell } from "../../mapBuilder/grid";
import { grids } from "../../mapBuilder/state";
import { CELL } from "../../mapBuilder/walls";
import { LayerName } from "../../models/floor";
import { setCenterPosition } from "../../position";
import { accessSystem } from "../../systems/access";
import { floorState } from "../../systems/floors/state";
import { gameState } from "../../systems/game/state";
import { getProperties } from "../../systems/properties/state";
import ShellIcon from "../shell/ShellIcon.vue";

const { t } = useI18n();

const KEY = "pa-minimap";
function readOpen(): boolean {
    try {
        return localStorage.getItem(KEY) === "1";
    } catch {
        return false;
    }
}
const open = ref(readOpen());
watch(open, (value) => {
    try {
        localStorage.setItem(KEY, value ? "1" : "0");
    } catch {
        // not remembered
    }
});

const canvas = ref<HTMLCanvasElement | null>(null);
const W = 220;
const H = 160;
const isDm = computed(() => gameState.reactive.isDm);

// What the map shows, in global units, and how it maps onto the little canvas
let view = { x: 0, y: 0, scale: 1 };

function draw(): void {
    const c = canvas.value;
    const floor = floorState.currentFloor.value;
    if (c === null || floor === undefined) return;
    const ctx = c.getContext("2d");
    if (ctx === null) return;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== W * dpr) {
        c.width = W * dpr;
        c.height = H * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const grid = grids.get(floor.name);
    const dm = gameState.raw.isDm;
    const data = grid === undefined ? undefined : dm && grid.editing ? grid.draft : grid.published;
    const cells: [number, number][] = [];
    if (data !== undefined) {
        for (const key of data.cells.keys()) {
            if (!dm && !grid!.explored.has(key)) continue;
            cells.push(parseCell(key));
        }
    }
    const tokens: { x: number; y: number; mine: boolean }[] = [];
    for (const shape of getAllShapes()) {
        if (shape.floor?.id !== floor.id || shape.layer?.name !== LayerName.Tokens) continue;
        if (shape.options.skipDraw ?? false) continue;
        const mine = accessSystem.hasAccessTo(shape.id, "edit");
        if (!dm && !mine) continue;
        if (!dm && (getProperties(shape.id)?.isInvisible ?? false)) continue;
        tokens.push({ x: shape.center.x, y: shape.center.y, mine });
    }

    // Screen corners in map units
    const tl = l2g(toLP(0, 0));
    const br = l2g(toLP(window.innerWidth, window.innerHeight));

    // Bounds: the map size if set, otherwise everything there is (rooms, tokens, the view)
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const size = grid?.settings.size;
    if (dm && size) {
        minX = size.x * CELL;
        minY = size.y * CELL;
        maxX = (size.x + size.w) * CELL;
        maxY = (size.y + size.h) * CELL;
    } else {
        for (const [x, y] of cells) {
            minX = Math.min(minX, x * CELL);
            minY = Math.min(minY, y * CELL);
            maxX = Math.max(maxX, (x + 1) * CELL);
            maxY = Math.max(maxY, (y + 1) * CELL);
        }
        for (const tk of tokens) {
            minX = Math.min(minX, tk.x - CELL);
            minY = Math.min(minY, tk.y - CELL);
            maxX = Math.max(maxX, tk.x + CELL);
            maxY = Math.max(maxY, tk.y + CELL);
        }
    }
    minX = Math.min(minX, tl.x);
    minY = Math.min(minY, tl.y);
    maxX = Math.max(maxX, br.x);
    maxY = Math.max(maxY, br.y);
    if (!Number.isFinite(minX)) return;
    const pad = 6;
    const scale = Math.min((W - pad * 2) / (maxX - minX), (H - pad * 2) / (maxY - minY));
    const offX = pad + (W - pad * 2 - (maxX - minX) * scale) / 2;
    const offY = pad + (H - pad * 2 - (maxY - minY) * scale) / 2;
    view = { x: minX - offX / scale, y: minY - offY / scale, scale };
    const px = (x: number): number => (x - view.x) * scale;
    const py = (y: number): number => (y - view.y) * scale;

    // Rooms
    const css = getComputedStyle(document.documentElement);
    ctx.fillStyle = css.getPropertyValue("--pa-muted").trim() || "#999";
    ctx.globalAlpha = 0.55;
    const cs = Math.max(1, CELL * scale);
    for (const [x, y] of cells) ctx.fillRect(px(x * CELL), py(y * CELL), cs + 0.5, cs + 0.5);
    ctx.globalAlpha = 1;

    // Tokens
    const primary = css.getPropertyValue("--pa-primary").trim() || "#5b9dff";
    for (const tk of tokens) {
        ctx.fillStyle = primary;
        ctx.beginPath();
        ctx.arc(px(tk.x), py(tk.y), 2.5, 0, Math.PI * 2);
        ctx.fill();
    }

    // The part of the map on screen
    ctx.strokeStyle = primary;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(px(tl.x), py(tl.y), (br.x - tl.x) * scale, (br.y - tl.y) * scale);
}

let timer: number | undefined;
function start(): void {
    window.clearInterval(timer);
    if (!open.value) return;
    draw();
    timer = window.setInterval(draw, 400);
}
onMounted(start);
onUnmounted(() => window.clearInterval(timer));
watch(open, () => requestAnimationFrame(start));

function goTo(event: MouseEvent): void {
    const rect = (event.currentTarget as HTMLCanvasElement).getBoundingClientRect();
    const x = view.x + (event.clientX - rect.left) / view.scale;
    const y = view.y + (event.clientY - rect.top) / view.scale;
    setCenterPosition(toGP(x, y));
    draw();
}
</script>

<template>
    <div class="minimap" :class="{ open }">
        <button
            class="mm-toggle"
            :title="open ? t('game.ui.help.minimap_hide') : t('game.ui.help.minimap_show')"
            :aria-pressed="open"
            @click="open = !open"
        >
            <ShellIcon name="map" :size="15" />
            <span v-if="open">{{ t("game.ui.help.minimap") }}</span>
        </button>
        <canvas
            v-if="open"
            ref="canvas"
            :style="{ width: `${W}px`, height: `${H}px` }"
            :title="isDm ? t('game.ui.help.minimap_hint_dm') : t('game.ui.help.minimap_hint')"
            @click="goTo"
        ></canvas>
    </div>
</template>

<style scoped lang="scss">
// Top left of the map, clear of the sidebar, turn bar and dock
.minimap {
    pointer-events: auto;
    position: absolute;
    top: 12px;
    left: 12px;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
}

.mm-toggle {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 9px;
    border: solid 1px var(--pa-border);
    border-radius: 8px;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.25);
    background-color: var(--pa-panel);
    color: var(--pa-muted);
    font: inherit;
    font-size: 12px;
    cursor: pointer;

    &:hover,
    .open & {
        color: var(--pa-primary);
    }
}

canvas {
    border: solid 1px var(--pa-border);
    border-radius: 10px;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.3);
    background-color: var(--pa-panel);
    cursor: pointer;
}
</style>
