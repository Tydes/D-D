import { socket } from "../api/socket";

import type {
    MapBuilderCellsData,
    MapBuilderEdgesData,
    MapBuilderEditingData,
    MapBuilderPublishedData,
    MapBuilderSetData,
    MapBuilderWallsSyncData,
} from "./api";
import { handlePickLockResult } from "./pickLock";
import type { PickLockResult } from "./pickLock";
import { handleWallsSync } from "./walls";

import { mapBuilderSystem } from ".";

socket.on("Location.Set", () => mapBuilderSystem.reset());

socket.on("MapBuilder.Set", (data: MapBuilderSetData) => mapBuilderSystem.loadFromServer(data));

socket.on("MapBuilder.Cells.Set", (data: MapBuilderCellsData) =>
    mapBuilderSystem.applyRemoteCells(data.floor, data.changes),
);

socket.on("MapBuilder.Edges.Set", (data: MapBuilderEdgesData) =>
    mapBuilderSystem.applyRemoteEdges(data.floor, data.changes),
);

socket.on("MapBuilder.Editing.Set", (data: MapBuilderEditingData) =>
    mapBuilderSystem.applyRemoteEditing(data.floor, data.editing),
);

socket.on("MapBuilder.Published", (data: MapBuilderPublishedData) => mapBuilderSystem.applyPublished(data));

socket.on("MapBuilder.Walls.Sync", async (data: MapBuilderWallsSyncData) => await handleWallsSync(data));

socket.on("MapBuilder.Door.Unlocked", (data: { floor: string; key: string }) =>
    mapBuilderSystem.markDoorUnlocked(data.floor, data.key),
);

socket.on("MapBuilder.PickLock.Result", (data: PickLockResult) => handlePickLockResult(data));
