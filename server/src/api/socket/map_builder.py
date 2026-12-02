"""
Map Builder socket events.

All write events are DM-only and checked here on the server.

Draft vs published:
- While the DM edits, cell/edge changes are stored in the draft columns and only sent to other DM connections.
- On "MapBuilder.Bake" the draft is copied to the published columns and sent to everyone,
  and the DM client sends the regenerated wall shapes in one batch ("MapBuilder.Walls.Sync"),
  so players' clients only rebuild vision once.
"""

import base64
import json
import re
import secrets
import time
from typing import Any

from pydantic import TypeAdapter, ValidationError

from ... import auth
from ...app import app, sio
from ...db.db import db
from ...db.models.floor import Floor
from ...db.models.floor_grid import FloorGrid, player_edges, public_settings
from ...db.models.layer import Layer
from ...db.models.player_room import PlayerRoom
from ...db.models.shape import Shape
from ...logs import logger
from ...models.role import Role
from ...state.game import game_state
from ...transform.to_api.shape import transform_shape
from ..helpers import _send_game
from ..models.shape import ApiShape
from .constants import GAME_NS

CHUNK_SIZE = 16
MAX_COORD = 5000  # cells; far beyond any realistic map
MAX_CHANGES = 50_000  # per message
MAX_STYLE = 255
MAX_TERRAIN = 32  # terrain ids (client: mapBuilder/terrain.ts MAX_TERRAIN)
EDGE_KEY_RE = re.compile(r"^-?\d{1,5},-?\d{1,5},[hv]$")
EDGE_KINDS = {"wall", "door", "window"}
MAX_WALL_SHAPES = 5_000  # per sync message
DEFAULT_LOCK_DC = 15
BACKGROUND_STYLES = {"none", "parchment", "stone", "grass", "water"}
WALL_STYLES = {"plain", "stone", "wood", "cave", "brick", "image"}
WALL_WIDTHS = {"thin", "medium", "thick"}
ASSET_HASH_RE = re.compile(r"^[a-zA-Z0-9_-]{1,128}$")
PICK_LOCK_COOLDOWN = 5.0  # seconds between attempts by one player on one door

# (player id, door uuid) -> time of the last pick lock attempt
_last_pick_attempt: dict[tuple[int, str], float] = {}

_shape_adapter: TypeAdapter[ApiShape] = TypeAdapter(ApiShape)


# ---------------------------------------------------------------- helpers


def _get_floor(pr: PlayerRoom, floor_name: Any) -> Floor | None:
    if not isinstance(floor_name, str):
        return None
    return Floor.get_or_none((Floor.location == pr.active_location) & (Floor.name == floor_name))


def _get_or_create_grid(floor: Floor) -> FloorGrid:
    grid = FloorGrid.get_or_none(FloorGrid.floor == floor)
    if grid is None:
        grid = FloorGrid.create(floor=floor)
    return grid


def _apply_cell_changes(cells_json: str, changes: list[list[int]]) -> str:
    data = json.loads(cells_json)
    chunk_size = int(data.get("chunkSize", CHUNK_SIZE))
    chunks: dict[str, str] = data.get("chunks", {})
    decoded: dict[str, bytearray] = {}

    for x, y, style in changes:
        cx, cy = x // chunk_size, y // chunk_size
        key = f"{cx},{cy}"
        chunk = decoded.get(key)
        if chunk is None:
            raw = chunks.get(key)
            chunk = bytearray(base64.b64decode(raw)) if raw else bytearray(chunk_size * chunk_size)
            decoded[key] = chunk
        chunk[(y - cy * chunk_size) * chunk_size + (x - cx * chunk_size)] = style

    for key, chunk in decoded.items():
        if any(chunk):
            chunks[key] = base64.b64encode(bytes(chunk)).decode("ascii")
        else:
            chunks.pop(key, None)

    return json.dumps({"chunkSize": chunk_size, "chunks": chunks}, separators=(",", ":"))


def _apply_edge_changes(edges_json: str, changes: list[Any]) -> str:
    edges: dict[str, Any] = json.loads(edges_json)
    for key, value in changes:
        if value is None:
            edges.pop(key, None)
        else:
            edges[key] = value
    return json.dumps(edges, separators=(",", ":"))


def _validate_cell_changes(raw: Any, max_value: int | None = None) -> list[list[int]] | None:
    limit = MAX_STYLE if max_value is None else max_value
    if not isinstance(raw, list) or len(raw) > MAX_CHANGES:
        return None
    out: list[list[int]] = []
    for c in raw:
        if not (isinstance(c, list) and len(c) == 3 and all(isinstance(v, int) and not isinstance(v, bool) for v in c)):
            return None
        x, y, style = c
        if abs(x) > MAX_COORD or abs(y) > MAX_COORD or not (0 <= style <= limit):
            return None
        out.append([x, y, style])
    return out


def _validate_edge_changes(raw: Any) -> list[Any] | None:
    if not isinstance(raw, list) or len(raw) > MAX_CHANGES:
        return None
    out: list[Any] = []
    for c in raw:
        if not (isinstance(c, list) and len(c) == 2 and isinstance(c[0], str) and EDGE_KEY_RE.match(c[0])):
            return None
        value = c[1]
        if value is not None:
            if not isinstance(value, dict) or value.get("kind") not in EDGE_KINDS:
                return None
            clean: dict[str, Any] = {"kind": value["kind"]}
            if isinstance(value.get("locked"), bool):
                clean["locked"] = value["locked"]
            dc = value.get("dc")
            if isinstance(dc, int) and not isinstance(dc, bool) and 1 <= dc <= 40:
                clean["dc"] = dc
            if value["kind"] == "door" and value.get("secret") is True:
                clean["secret"] = True
            value = clean
        out.append([c[0], value])
    return out


async def _send_to_dms(pr: PlayerRoom, event: str, data: Any, skip_sid: str | None):
    for psid, tpr in game_state.get_t(active_location=pr.active_location):
        if psid == skip_sid or tpr.role != Role.DM:
            continue
        await _send_game(event, data, room=psid)


def _parse_options(raw: str | None) -> dict[str, Any]:
    """Shape options are stored as JSON of [key, value] pairs (client: JSON.stringify(Object.entries(options)))."""
    try:
        parsed = json.loads(raw or "[]")
    except (TypeError, ValueError):
        return {}
    if isinstance(parsed, dict):
        return parsed
    if isinstance(parsed, list):
        out: dict[str, Any] = {}
        for item in parsed:
            if isinstance(item, list) and len(item) == 2 and isinstance(item[0], str):
                out[item[0]] = item[1]
        return out
    return {}


def _is_generated_options(raw: str | None) -> bool:
    tag = _parse_options(raw).get("mapBuilder")
    return isinstance(tag, dict) and isinstance(tag.get("key"), str)


def _is_generated_shape(shape: Shape) -> bool:
    return _is_generated_options(shape.options)


async def send_map_builder_data(sid: str, pr: PlayerRoom, floors: list[Floor]):
    """Called from location loading: sends the grid of every floor that has one."""
    is_dm = pr.role == Role.DM
    for floor in floors:
        grid = FloorGrid.get_or_none(FloorGrid.floor == floor)
        if grid is None:
            continue
        await _send_game(
            "MapBuilder.Set",
            grid.as_dict(include_draft=is_dm, player_name=None if is_dm else pr.player.name),
            room=sid,
        )


# ---------------------------------------------------------------- events


@sio.on("MapBuilder.Cells.Set", namespace=GAME_NS)
@auth.login_required(app, sio, "game")
async def set_cells(sid: str, raw_data: Any):
    pr: PlayerRoom = game_state.get(sid)
    if pr.role != Role.DM:
        logger.warning(f"{pr.player.name} attempted to paint Map Builder cells")
        return

    if not isinstance(raw_data, dict):
        return
    floor = _get_floor(pr, raw_data.get("floor"))
    changes = _validate_cell_changes(raw_data.get("changes"))
    if floor is None or changes is None:
        logger.warning(f"{pr.player.name} sent invalid Map Builder cell data")
        return

    with db.atomic():
        grid = _get_or_create_grid(floor)
        size = _map_size(grid)
        if size is not None:
            # Painting outside the chosen map size is ignored; erasing is always allowed
            changes = [
                c
                for c in changes
                if c[2] == 0
                or (size["x"] <= c[0] < size["x"] + size["w"] and size["y"] <= c[1] < size["y"] + size["h"])
            ]
        grid.cells = _apply_cell_changes(grid.cells, changes)
        grid.editing = True
        grid.save()

    await _send_to_dms(pr, "MapBuilder.Cells.Set", {"floor": floor.name, "changes": changes}, skip_sid=sid)


@sio.on("MapBuilder.Terrain.Set", namespace=GAME_NS)
@auth.login_required(app, sio, "game")
async def set_terrain(sid: str, raw_data: Any):
    """Painted ground: same squares format as cells, terrain ids instead of floor styles."""
    pr: PlayerRoom = game_state.get(sid)
    if pr.role != Role.DM:
        logger.warning(f"{pr.player.name} attempted to paint Map Builder terrain")
        return

    if not isinstance(raw_data, dict):
        return
    floor = _get_floor(pr, raw_data.get("floor"))
    changes = _validate_cell_changes(raw_data.get("changes"), max_value=MAX_TERRAIN)
    if floor is None or changes is None:
        logger.warning(f"{pr.player.name} sent invalid Map Builder terrain data")
        return

    with db.atomic():
        grid = _get_or_create_grid(floor)
        size = _map_size(grid)
        if size is not None:
            changes = [
                c
                for c in changes
                if c[2] == 0
                or (size["x"] <= c[0] < size["x"] + size["w"] and size["y"] <= c[1] < size["y"] + size["h"])
            ]
        grid.terrain = _apply_cell_changes(grid.terrain, changes)
        grid.editing = True
        grid.save()

    await _send_to_dms(pr, "MapBuilder.Terrain.Set", {"floor": floor.name, "changes": changes}, skip_sid=sid)


@sio.on("MapBuilder.Edges.Set", namespace=GAME_NS)
@auth.login_required(app, sio, "game")
async def set_edges(sid: str, raw_data: Any):
    pr: PlayerRoom = game_state.get(sid)
    if pr.role != Role.DM:
        logger.warning(f"{pr.player.name} attempted to change Map Builder edges")
        return

    if not isinstance(raw_data, dict):
        return
    floor = _get_floor(pr, raw_data.get("floor"))
    changes = _validate_edge_changes(raw_data.get("changes"))
    if floor is None or changes is None:
        logger.warning(f"{pr.player.name} sent invalid Map Builder edge data")
        return

    with db.atomic():
        grid = _get_or_create_grid(floor)
        grid.edges = _apply_edge_changes(grid.edges, changes)
        grid.editing = True
        grid.save()

    await _send_to_dms(pr, "MapBuilder.Edges.Set", {"floor": floor.name, "changes": changes}, skip_sid=sid)


@sio.on("MapBuilder.Editing.Set", namespace=GAME_NS)
@auth.login_required(app, sio, "game")
async def set_editing(sid: str, raw_data: Any):
    pr: PlayerRoom = game_state.get(sid)
    if pr.role != Role.DM:
        logger.warning(f"{pr.player.name} attempted to change Map Builder edit mode")
        return

    if not isinstance(raw_data, dict) or not isinstance(raw_data.get("editing"), bool):
        return
    floor = _get_floor(pr, raw_data.get("floor"))
    if floor is None:
        return

    grid = _get_or_create_grid(floor)
    grid.editing = raw_data["editing"]
    grid.save()

    await _send_to_dms(pr, "MapBuilder.Editing.Set", {"floor": floor.name, "editing": grid.editing}, skip_sid=sid)


@sio.on("MapBuilder.Bake", namespace=GAME_NS)
@auth.login_required(app, sio, "game")
async def bake(sid: str, raw_data: Any):
    """Publish the draft to everyone. The DM client follows this with MapBuilder.Walls.Sync."""
    pr: PlayerRoom = game_state.get(sid)
    if pr.role != Role.DM:
        logger.warning(f"{pr.player.name} attempted to bake a Map Builder map")
        return

    if not isinstance(raw_data, dict):
        return
    floor = _get_floor(pr, raw_data.get("floor"))
    if floor is None:
        return

    grid = _get_or_create_grid(floor)
    grid.published_cells = grid.cells
    grid.published_edges = grid.edges
    grid.published_terrain = grid.terrain
    grid.editing = False
    grid.save()

    data = {
        "floor": floor.name,
        "publishedCells": json.loads(grid.published_cells),
        "publishedEdges": json.loads(grid.published_edges),
        "publishedTerrain": json.loads(grid.published_terrain),
    }
    # Players get secret doors as plain walls (see player_edges)
    player_data = {**data, "publishedEdges": player_edges(grid.published_edges)}
    for psid, tpr in game_state.get_t(active_location=pr.active_location):
        if psid == sid:
            continue
        await _send_game("MapBuilder.Published", data if tpr.role == Role.DM else player_data, room=psid)


@sio.on("MapBuilder.Walls.Sync", namespace=GAME_NS)
@auth.login_required(app, sio, "game")
async def sync_walls(sid: str, raw_data: Any):
    """
    Batched replacement of generated wall/door/window shapes on a floor's map layer.
    raw_data: {"floor": str, "add": ApiShape[], "remove": uuid[]}
    Only shapes tagged with options.mapBuilder can be removed through this event.
    """
    pr: PlayerRoom = game_state.get(sid)
    if pr.role != Role.DM:
        logger.warning(f"{pr.player.name} attempted to sync Map Builder walls")
        return

    if not isinstance(raw_data, dict):
        return
    floor = _get_floor(pr, raw_data.get("floor"))
    raw_add = raw_data.get("add", [])
    raw_remove = raw_data.get("remove", [])
    if (
        floor is None
        or not isinstance(raw_add, list)
        or not isinstance(raw_remove, list)
        or len(raw_add) > MAX_WALL_SHAPES
        or len(raw_remove) > MAX_WALL_SHAPES
        or not all(isinstance(u, str) for u in raw_remove)
    ):
        logger.warning(f"{pr.player.name} sent invalid Map Builder wall data")
        return

    layer = Layer.get_or_none((Layer.floor == floor) & (Layer.name == "map"))
    if layer is None:
        logger.error(f"Map layer not found on floor {floor.name}")
        return

    try:
        to_add = [_shape_adapter.validate_python(s) for s in raw_add]
    except ValidationError as e:
        logger.warning(f"{pr.player.name} sent invalid Map Builder wall shapes: {e.errors()}")
        return

    for s in to_add:
        if not _is_generated_options(s.options):
            logger.warning(f"{pr.player.name} tried to add a non Map Builder shape through Walls.Sync")
            return

    # Imported here to avoid a circular import (api.common.shapes imports the shape socket module)
    from ..common.shapes import create_shape

    removed: list[str] = []
    created: list[Shape] = []
    with db.atomic():
        if raw_remove:
            for shape in Shape.select().where((Shape.uuid << raw_remove) & (Shape.layer == layer)):  # type: ignore
                if not _is_generated_shape(shape):
                    continue
                removed.append(str(shape.uuid))
                shape.delete_instance(True)
            # Re-number the remaining shapes on the layer so indices stay contiguous
            for index, shape in enumerate(Shape.select().where(Shape.layer == layer).order_by(Shape.index)):
                if shape.index != index:
                    Shape.update(index=index).where(Shape.uuid == shape.uuid).execute()

        for s in to_add:
            shape = create_shape(s, layer=layer)
            if shape is not None:
                created.append(shape)

    for room_player in pr.room.players:
        for psid in game_state.get_sids(player=room_player.player, active_location=pr.active_location):
            if psid == sid:
                continue
            await _send_game(
                "MapBuilder.Walls.Sync",
                {
                    "floor": floor.name,
                    "layer": "map",
                    "add": [transform_shape(shape, room_player) for shape in created],
                    "remove": removed,
                },
                room=psid,
            )


# ---------------------------------------------------------------- pick lock

UNLOCKED_PERMISSIONS = {"enabled": ["default"], "request": [], "disabled": []}


def _unlock_edge(edges_json: str, key: str) -> str:
    edges: dict[str, Any] = json.loads(edges_json)
    edge = edges.get(key)
    if isinstance(edge, dict) and edge.get("kind") == "door":
        edge["locked"] = False
    return json.dumps(edges, separators=(",", ":"))


@sio.on("MapBuilder.PickLock", namespace=GAME_NS)
@auth.login_required(app, sio, "game")
async def pick_lock(sid: str, raw_data: Any):
    """
    A player tries to pick a locked Map Builder door. The server rolls (so results can't be faked),
    compares with the door's DC, and on success unlocks the door for everyone.
    raw_data: {"door": uuid, "modifier": int}
    """
    from .shape.options import set_options_deep

    pr: PlayerRoom = game_state.get(sid)
    if not isinstance(raw_data, dict) or not isinstance(raw_data.get("door"), str):
        return
    modifier = raw_data.get("modifier", 0)
    if not isinstance(modifier, int) or isinstance(modifier, bool):
        modifier = 0
    modifier = max(-5, min(20, modifier))

    shape = Shape.get_or_none(Shape.uuid == raw_data["door"])
    if shape is None or shape.layer is None:
        return
    tag = _parse_options(shape.options).get("mapBuilder")
    if not isinstance(tag, dict) or tag.get("kind") != "door" or not isinstance(tag.get("key"), str):
        logger.warning(f"{pr.player.name} tried to pick a lock on a shape that isn't a Map Builder door")
        return
    floor = shape.layer.floor
    if floor.location != pr.active_location:
        return
    grid = FloorGrid.get_or_none(FloorGrid.floor == floor)
    if grid is None:
        return
    edge = json.loads(grid.published_edges).get(tag["key"])
    if not isinstance(edge, dict) or edge.get("kind") != "door" or not edge.get("locked", False):
        return  # not locked (any more)

    attempt_key = (pr.player.id, str(shape.uuid))
    now = time.monotonic()
    if now - _last_pick_attempt.get(attempt_key, 0.0) < PICK_LOCK_COOLDOWN:
        return
    _last_pick_attempt[attempt_key] = now

    dc = edge.get("dc", DEFAULT_LOCK_DC)
    if not isinstance(dc, int):
        dc = DEFAULT_LOCK_DC
    roll = secrets.randbelow(20) + 1
    total = roll + modifier
    success = total >= dc

    if success:
        with db.atomic():
            grid.published_edges = _unlock_edge(grid.published_edges, tag["key"])
            grid.edges = _unlock_edge(grid.edges, tag["key"])
            grid.save()
            set_options_deep(shape, "door", "permissions", UNLOCKED_PERMISSIONS)
        room = pr.active_location.get_path()
        await _send_game(
            "Shape.Options.Door.Permissions.Set",
            {"shape": str(shape.uuid), "value": UNLOCKED_PERMISSIONS},
            room=room,
        )
        await _send_game("MapBuilder.Door.Unlocked", {"floor": floor.name, "key": tag["key"]}, room=room)

    result = {
        "player": pr.player.name,
        "door": str(shape.uuid),
        "roll": roll,
        "modifier": modifier,
        "total": total,
        "success": success,
    }
    # The player doesn't learn the DC; DMs do
    await _send_game("MapBuilder.PickLock.Result", result, room=sid)
    for psid, tpr in game_state.get_t(active_location=pr.active_location):
        if tpr.role == Role.DM and psid != sid:
            await _send_game("MapBuilder.PickLock.Result", {**result, "dc": dc}, room=psid)


# ---------------------------------------------------------------- explored memory


def _validate_points(raw: Any) -> list[list[int]] | None:
    if not isinstance(raw, list) or len(raw) > MAX_CHANGES:
        return None
    out: list[list[int]] = []
    for c in raw:
        if not (isinstance(c, list) and len(c) == 2 and all(isinstance(v, int) and not isinstance(v, bool) for v in c)):
            return None
        if abs(c[0]) > MAX_COORD or abs(c[1]) > MAX_COORD:
            return None
        out.append([c[0], c[1], 1])
    return out


@sio.on("MapBuilder.Explored.Add", namespace=GAME_NS)
@auth.login_required(app, sio, "game")
async def add_explored(sid: str, raw_data: Any):
    """A player's client reports squares it has now seen. Stored per player."""
    pr: PlayerRoom = game_state.get(sid)
    if pr.role == Role.DM or not isinstance(raw_data, dict):
        return
    floor = _get_floor(pr, raw_data.get("floor"))
    changes = _validate_points(raw_data.get("cells"))
    if floor is None or changes is None or len(changes) == 0:
        return
    with db.atomic():
        grid = FloorGrid.get_or_none(FloorGrid.floor == floor)
        if grid is None:
            return
        explored: dict[str, str | dict[str, Any]] = json.loads(grid.explored or "{}")
        current = explored.get(pr.player.name)
        current_json = json.dumps(current) if isinstance(current, dict) else '{"chunkSize": 16, "chunks": {}}'
        explored[pr.player.name] = json.loads(_apply_cell_changes(current_json, changes))
        grid.explored = json.dumps(explored, separators=(",", ":"))
        grid.save()


@sio.on("MapBuilder.Explored.Reset", namespace=GAME_NS)
@auth.login_required(app, sio, "game")
async def reset_explored(sid: str, raw_data: Any):
    """DM: forget what every player has explored on a floor."""
    pr: PlayerRoom = game_state.get(sid)
    if pr.role != Role.DM:
        logger.warning(f"{pr.player.name} attempted to reset explored memory")
        return
    if not isinstance(raw_data, dict):
        return
    floor = _get_floor(pr, raw_data.get("floor"))
    if floor is None:
        return
    grid = FloorGrid.get_or_none(FloorGrid.floor == floor)
    if grid is None:
        return
    grid.explored = "{}"
    grid.save()
    await _send_game("MapBuilder.Explored.Reset", {"floor": floor.name}, room=pr.active_location.get_path())


# ---------------------------------------------------------------- floor settings (sun shadows)


def _validate_settings(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    out: dict[str, Any] = {}
    sun = raw.get("sun")
    if sun is not None:
        if not isinstance(sun, dict):
            return None
        enabled = sun.get("enabled", False)
        angle = sun.get("angle", 135)
        length = sun.get("length", 1.5)
        if not isinstance(enabled, bool) or not isinstance(angle, (int, float)) or not isinstance(length, (int, float)):
            return None
        out["sun"] = {
            "enabled": enabled,
            "angle": int(angle) % 360,
            "length": round(max(0.25, min(6.0, float(length))), 2),
        }
    background = raw.get("background")
    if background is not None:
        if background not in BACKGROUND_STYLES:
            return None
        out["background"] = background
    walls = raw.get("walls")
    if walls is not None:
        if not isinstance(walls, dict):
            return None
        style = walls.get("style", "plain")
        width = walls.get("width", "thin")
        image = walls.get("image")
        if style not in WALL_STYLES or width not in WALL_WIDTHS:
            return None
        clean_walls: dict[str, Any] = {"style": style, "width": width}
        if image is not None:
            if not isinstance(image, str) or not ASSET_HASH_RE.match(image):
                return None
            clean_walls["image"] = image
        out["walls"] = clean_walls
    if "rooms" in raw:
        rooms = _validate_rooms(raw["rooms"])
        if rooms is None:
            return None
        out["rooms"] = rooms
    if "links" in raw:
        links = raw["links"]
        if not isinstance(links, list) or len(links) > 200:
            return None
        clean_links: list[dict[str, Any]] = []
        for link in links:
            if not isinstance(link, dict):
                return None
            cell = link.get("cell")
            to = link.get("to")
            kind = link.get("kind")
            if not isinstance(cell, str) or not ANCHOR_RE.match(cell):
                return None
            if not isinstance(to, str) or not 0 < len(to) <= 100 or kind not in ("up", "down", "ladder"):
                return None
            clean_links.append({"cell": cell, "to": to, "kind": kind})
        out["links"] = clean_links
    if "town" in raw:
        if not isinstance(raw["town"], bool):
            return None
        out["town"] = raw["town"]
    if "size" in raw:
        size = raw["size"]
        if size is None:
            out["size"] = None  # unlimited
        else:
            if not isinstance(size, dict):
                return None
            vals = [size.get(k) for k in ("x", "y", "w", "h")]
            nums: list[int] = [v for v in vals if isinstance(v, int) and not isinstance(v, bool)]
            if len(nums) != 4:
                return None
            x, y, w, h = nums
            if abs(x) > MAX_COORD or abs(y) > MAX_COORD or not (5 <= w <= 500) or not (5 <= h <= 500):
                return None
            out["size"] = {"x": x, "y": y, "w": w, "h": h}
    return out


ANCHOR_RE = re.compile(r"^-?\d{1,4},-?\d{1,4}$")
MAX_ROOMS = 500
ROOM_TEXT_LIMITS = {"name": 80, "description": 4000, "notes": 4000, "encounter": 4000}


def _validate_rooms(raw: Any) -> list[dict[str, Any]] | None:
    if not isinstance(raw, list) or len(raw) > MAX_ROOMS:
        return None
    out: list[dict[str, Any]] = []
    for r in raw:
        if not isinstance(r, dict):
            return None
        anchor = r.get("anchor")
        if not isinstance(anchor, str) or not ANCHOR_RE.match(anchor):
            return None
        number = r.get("number")
        if number is not None and (not isinstance(number, int) or isinstance(number, bool) or not 0 <= number <= 9999):
            return None
        room: dict[str, Any] = {"anchor": anchor, "number": number, "show": r.get("show") is True}
        for key, limit in ROOM_TEXT_LIMITS.items():
            value = r.get(key, "")
            if not isinstance(value, str):
                return None
            room[key] = value[:limit]
        out.append(room)
    return out


def _map_size(grid: Any) -> dict[str, int] | None:
    try:
        size = json.loads(grid.settings or "{}").get("size")
    except ValueError:
        return None
    return size if isinstance(size, dict) else None


@sio.on("MapBuilder.Settings.Set", namespace=GAME_NS)
@auth.login_required(app, sio, "game")
async def set_settings(sid: str, raw_data: Any):
    pr: PlayerRoom = game_state.get(sid)
    if pr.role != Role.DM:
        logger.warning(f"{pr.player.name} attempted to change Map Builder settings")
        return
    if not isinstance(raw_data, dict):
        return
    floor = _get_floor(pr, raw_data.get("floor"))
    settings = _validate_settings(raw_data.get("settings"))
    if floor is None or settings is None:
        return
    with db.atomic():
        grid = _get_or_create_grid(floor)
        current = json.loads(grid.settings or "{}")
        current.update(settings)
        grid.settings = json.dumps(current, separators=(",", ":"))
        grid.save()
    # Room notes are DM-only, so DMs and players get different copies
    public = public_settings(current, dm=False)
    for psid, tpr in game_state.get_t(active_location=pr.active_location):
        if psid == sid:
            continue
        await _send_game(
            "MapBuilder.Settings.Set",
            {"floor": floor.name, "settings": current if tpr.role == Role.DM else public},
            room=psid,
        )


# ---------------------------------------------------------------- stairs and ladders


@sio.on("MapBuilder.Link.Take", namespace=GAME_NS)
@auth.login_required(app, sio, "game")
async def take_link(sid: str, raw_data: Any):
    """
    Move a token up or down a staircase/ladder. Players can't move shapes between floors directly, so the
    server checks: the token is theirs (edit access), it stands on a linked square of its floor, and the
    link points at a floor of this location. Then it moves the token and tells everyone.
    """
    from ...models.access import has_ownership
    from ..models.shape import ShapeFloorChange

    pr: PlayerRoom = game_state.get(sid)
    if not isinstance(raw_data, dict):
        return False
    uuid = raw_data.get("shape")
    cell = raw_data.get("cell")
    if not isinstance(uuid, str) or not isinstance(cell, str) or not ANCHOR_RE.match(cell):
        return False
    shape = Shape.get_or_none(Shape.uuid == uuid)
    if shape is None or shape.layer is None or shape.layer.floor.location != pr.active_location:
        return False
    if pr.role != Role.DM and not has_ownership(shape, pr, edit=True):
        logger.warning(f"{pr.player.name} attempted to move a token they don't control between floors")
        return False
    from_floor = shape.layer.floor
    grid = FloorGrid.get_or_none(FloorGrid.floor == from_floor)
    if grid is None:
        return False
    links = json.loads(grid.settings or "{}").get("links") or []
    link = next((lk for lk in links if isinstance(lk, dict) and lk.get("cell") == cell), None)
    if link is None:
        return False
    # The token must actually be near the stairs (its reference point within a couple of squares)
    cx, cy = (int(v) for v in cell.split(","))
    size = grid.cell_size or 50
    if abs(shape.x - cx * size) > 2 * size or abs(shape.y - cy * size) > 2 * size:
        return False
    to_floor = Floor.get_or_none(location=pr.active_location, name=link.get("to"))
    if to_floor is None:
        return False
    layer = Layer.get_or_none(floor=to_floor, name=shape.layer.name)
    if layer is None:
        return False
    with db.atomic():
        old_layer = shape.layer
        old_index = shape.index
        shape.layer = layer
        shape.index = layer.shapes.count()
        shape.save()
        Shape.update(index=Shape.index - 1).where((Shape.layer == old_layer) & (Shape.index >= old_index)).execute()
    data = ShapeFloorChange(uuids=[uuid], floor=to_floor.name)
    await _send_game("Shapes.Floor.Change", data.model_dump(), room=pr.active_location.get_path())
    return True


# ---------------------------------------------------------------- built-in stamps


STAMP_NAME_RE = re.compile(r"^[a-z0-9-]{1,40}$")


@sio.on("MapBuilder.Stamps.Ensure", namespace=GAME_NS)
@auth.login_required(app, sio, "game")
async def ensure_stamps(sid: str, raw_data: Any = None):
    """
    DM: make sure every built-in stamp image (server/static/img/stamps/*.png) exists as a regular asset,
    so props can be placed as ordinary image shapes. Returns {name: {"assetId": int, "fileHash": str}}.
    The files ship with the app; nothing is read from the client.
    """
    import hashlib

    from ...db.models.asset import Asset
    from ...storage import get_storage
    from ...utils import STATIC_DIR

    pr: PlayerRoom = game_state.get(sid)
    if pr.role != Role.DM:
        logger.warning(f"{pr.player.name} attempted to install Map Builder stamps")
        return {}

    storage = get_storage()
    result: dict[str, dict[str, Any]] = {}
    for path in sorted((STATIC_DIR / "img" / "stamps").glob("*.png")):
        name = path.stem
        if not STAMP_NAME_RE.match(name):
            continue
        data = path.read_bytes()
        file_hash = hashlib.sha1(data).hexdigest()
        if not await storage.exists(file_hash):
            await storage.store(file_hash, data)
        asset, created = Asset.get_or_create(
            file_hash=file_hash,
            kind="regular",
            defaults={"extension": "png", "file_size": len(data)},
        )
        if created:
            try:
                await asset.generate_thumbnails()
            except Exception:  # thumbnails are optional
                logger.exception(f"Could not create thumbnails for stamp {name}")
        result[name] = {"assetId": asset.id, "fileHash": file_hash}
    return result


async def relink_renamed_floor(pr: PlayerRoom, old_name: str, new_name: str) -> None:
    """Stairs and ladders point at floors by name: after a rename, point them at the new name (and tell everyone)."""
    if old_name == new_name:
        return
    changed: list[tuple[Floor, dict[str, Any]]] = []
    with db.atomic():
        for floor in Floor.select().where(Floor.location == pr.active_location):
            grid = FloorGrid.get_or_none(FloorGrid.floor == floor)
            if grid is None:
                continue
            settings = json.loads(grid.settings or "{}")
            links = settings.get("links")
            if not isinstance(links, list) or not any(
                isinstance(link, dict) and link.get("to") == old_name for link in links
            ):
                continue
            settings["links"] = [
                {**link, "to": new_name} if isinstance(link, dict) and link.get("to") == old_name else link
                for link in links
            ]
            grid.settings = json.dumps(settings, separators=(",", ":"))
            grid.save()
            changed.append((floor, settings))
    for floor, settings in changed:
        public = public_settings(settings, dm=False)
        for psid, tpr in game_state.get_t(active_location=pr.active_location):
            await _send_game(
                "MapBuilder.Settings.Set",
                {"floor": floor.name, "settings": settings if tpr.role == Role.DM else public},
                room=psid,
            )
