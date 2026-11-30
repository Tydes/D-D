// Personal "eye" toggles in the Layers panel. Hiding a layer only affects this
// browser (like hiding a layer in Photoshop): players are not affected and
// nothing is saved to the server. Floors hidden from players use the floor's
// own playerVisible setting instead.

import { reactive } from "vue";

import type { FloorId, LayerName } from "../../models/floor";
import { floorSystem } from "../../systems/floors";

const hidden = reactive(new Set<string>());

function key(floorId: FloorId, layer: LayerName): string {
    return `${floorId}:${layer}`;
}

export function isLayerHidden(floorId: FloorId, layer: LayerName): boolean {
    return hidden.has(key(floorId, layer));
}

export function setLayerHidden(floorId: FloorId, layer: LayerName, hide: boolean): void {
    const floor = floorSystem.getFloor({ id: floorId }, false);
    if (floor === undefined) return;
    const canvas = floorSystem.getLayer(floor, layer)?.canvas;
    if (canvas === undefined) return;
    // visibility (not display): floor switching already uses display to show/hide whole floors
    if (hide) {
        hidden.add(key(floorId, layer));
        canvas.style.visibility = "hidden";
    } else {
        hidden.delete(key(floorId, layer));
        canvas.style.removeProperty("visibility");
    }
}
