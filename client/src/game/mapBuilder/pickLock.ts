/**
 * Pick lock: players can try to pick a locked Map Builder door instead of only asking the DM.
 * The roll happens on the server (d20 + the player's bonus vs the door's DC), so it can't be faked.
 */

import { POSITION, useToast } from "vue-toastification";

import type { GlobalId, LocalId } from "../../core/id";
import { i18n } from "../../i18n";
import { sendRequest } from "../api/emits/logic";
import { socket } from "../api/socket";
import { getGlobalId, getShape } from "../id";
// eslint-disable-next-line import/default
import PickLockToast from "../ui/toasts/PickLockToast.vue";

import { getMapBuilderTag } from "./walls";

const toast = useToast();
const MODIFIER_KEY = "mapBuilder.pickLockModifier";

export interface PickLockResult {
    player: string;
    door: string;
    roll: number;
    modifier: number;
    total: number;
    success: boolean;
    /** Only sent to the DM */
    dc?: number;
}

export function getPickLockModifier(): number {
    try {
        const raw = localStorage.getItem(MODIFIER_KEY);
        const value = raw === null ? 0 : Number.parseInt(raw, 10);
        return Number.isFinite(value) ? value : 0;
    } catch {
        return 0;
    }
}

export function setPickLockModifier(value: number): void {
    try {
        localStorage.setItem(MODIFIER_KEY, String(value));
    } catch {
        // storage unavailable: just don't remember it
    }
}

export function isMapBuilderDoor(id: LocalId): boolean {
    const shape = getShape(id);
    return shape !== undefined && getMapBuilderTag(shape)?.kind === "door";
}

/** Called by the select tool when a player clicks a locked Map Builder door. */
export function showPickLockPrompt(id: LocalId): void {
    const door = getGlobalId(id);
    if (door === undefined) return;
    toast.info(
        { component: PickLockToast, props: { door } },
        { timeout: 20_000, position: POSITION.TOP_RIGHT, closeOnClick: false, icon: false },
    );
}

export function pickLock(door: GlobalId, modifier: number): void {
    socket.emit("MapBuilder.PickLock", { door, modifier });
}

export function askDmToOpen(door: GlobalId): void {
    sendRequest({ door, logic: "door" });
    toast.info(i18n.global.t("game.ui.tools.MapBuilderTool.request_sent"), { position: POSITION.TOP_RIGHT });
}

function formatRoll(r: PickLockResult): string {
    const sign = r.modifier < 0 ? "−" : "+";
    return `${r.roll} ${sign} ${Math.abs(r.modifier)} = ${r.total}`;
}

/** Results arrive for the player who rolled and for the DM (who also sees the DC). */
export function handlePickLockResult(r: PickLockResult): void {
    const t = i18n.global.t;
    if (r.dc === undefined) {
        // We're the player who rolled
        if (r.success) {
            toast.success(t("game.ui.tools.MapBuilderTool.pick_success", { roll: formatRoll(r) }), {
                position: POSITION.TOP_RIGHT,
            });
            // The door is unlocked for everyone now; ask to open it straight away
            sendRequest({ door: r.door as GlobalId, logic: "door" });
        } else {
            toast.warning(t("game.ui.tools.MapBuilderTool.pick_fail", { roll: formatRoll(r) }), {
                position: POSITION.TOP_RIGHT,
            });
        }
    } else {
        const key = r.success ? "pick_dm_success" : "pick_dm_fail";
        toast.info(t(`game.ui.tools.MapBuilderTool.${key}`, { player: r.player, roll: formatRoll(r), dc: r.dc }), {
            position: POSITION.TOP_RIGHT,
            timeout: 10_000,
        });
    }
}
