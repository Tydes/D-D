import { getImageSrcFromHash } from "../../../assets/utils";
import type { SyncMode } from "../../../core/models/types";
import type { IShape } from "../../interfaces/shape";
import { drawMapBuilder, drawMapBuilderBackground } from "../../mapBuilder/render";
import { FloorType } from "../../models/floor";
import { floorSystem } from "../../systems/floors";
import { positionState } from "../../systems/position/state";
import { locationSettingsState } from "../../systems/settings/location/state";
import { visionState } from "../../vision/state";
import { getPattern } from "../floor";

import { Layer } from "./layer";

const patternImages: Record<string, HTMLImageElement> = {};

export class MapLayer extends Layer {
    // Ambient-light barriers (e.g. Map Builder windows) can live on the map layer too.
    // Same registration as the lighting layer: enter/exit cover layer changes, removeShape covers deletion.
    enterLayer(shape: IShape): void {
        if (shape.options.ambientBarrier ?? false) visionState.addAmbientBarrier(shape.id, this.floor);
    }

    exitLayer(shape: IShape): void {
        if (shape.options.ambientBarrier ?? false) visionState.removeAmbientBarrier(shape.id, this.floor);
    }

    removeShape(shape: IShape, options: { sync: SyncMode; recalculate: boolean; dropShapeId: boolean }): boolean {
        const removed = super.removeShape(shape, options);
        if (removed && (shape.options.ambientBarrier ?? false)) {
            visionState.removeAmbientBarrier(shape.id, this.floor);
        }
        return removed;
    }

    draw(_doClear?: boolean): void {
        if (!this.valid) {
            this.clear();

            const floor = floorSystem.getFloor({ id: this.floor });

            let floorBackground = floor?.backgroundValue;
            if (floorBackground === undefined) {
                if (floor?.type === FloorType.Air) {
                    floorBackground = locationSettingsState.raw.airMapBackground.value ?? undefined;
                } else if (floor?.type === FloorType.Ground) {
                    floorBackground = locationSettingsState.raw.groundMapBackground.value ?? undefined;
                } else {
                    floorBackground = locationSettingsState.raw.undergroundMapBackground.value ?? undefined;
                }
            }

            if (floorBackground !== undefined && floorBackground !== "none") {
                let background: string | CanvasPattern | null = null;

                if (floorBackground.startsWith("rgb")) {
                    background = floorBackground;
                } else if (floorBackground.startsWith("pattern")) {
                    background = this.getPatternBackground(floorBackground);
                }

                if (background !== null) {
                    this.ctx.fillStyle = background;
                    this.ctx.fillRect(0, 0, this.width, this.height);
                }
            }

            // Map Builder procedural background (parchment, grass, ...) goes under everything on this layer
            drawMapBuilderBackground(this.ctx, this.floor, this.width, this.height);
            // Map Builder floors go under this layer's shapes (props, images); walls, doors and windows go on top
            drawMapBuilder(this.ctx, this.floor, "floors");
            super.draw(false);
            drawMapBuilder(this.ctx, this.floor, "overlay");
            this.valid = true;
        }
    }

    private getPatternBackground(backgroundValue: string): CanvasPattern | null {
        const patternData = getPattern(backgroundValue);
        if (patternData === undefined) return null;

        const hash = patternData.hash;
        const patternImage = patternImages[hash];
        if (patternImage === undefined) {
            const img = new Image();
            patternImages[hash] = img;
            img.src = getImageSrcFromHash(hash);
            img.addEventListener("load", () => {
                this.invalidate(true);
            });
        } else if (patternImage.loading) {
            const pattern = this.ctx.createPattern(patternImage, "repeat");
            const state = positionState.readonly;
            const panX = (patternData.offsetX + state.panX) * state.zoom;
            const panY = (patternData.offsetY + state.panY) * state.zoom;
            const scaleX = patternData.scaleX * state.zoom;
            const scaleY = patternData.scaleY * state.zoom;

            pattern?.setTransform(new DOMMatrix([scaleX, 0, 0, scaleY, panX, panY]));
            return pattern;
        }
        return null;
    }
}
