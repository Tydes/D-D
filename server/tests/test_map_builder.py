"""Map Builder server checks: what players are allowed to see, and that bad input is refused.

Run from the server folder: uv run pytest
"""

import base64
import json

from src.api.socket.map_builder import (
    _apply_cell_changes,
    _apply_edge_changes,
    _validate_cell_changes,
    _validate_edge_changes,
    _validate_settings,
)
from src.db.models.floor_grid import player_edges, public_settings

EMPTY_CELLS = json.dumps({"chunkSize": 16, "chunks": {}})


def cells_of(cells_json: str) -> dict[tuple[int, int], int]:
    """Decode the chunked server format back to {(x, y): style}."""
    data = json.loads(cells_json)
    size = data["chunkSize"]
    out = {}
    for key, encoded in data["chunks"].items():
        cx, cy = (int(v) for v in key.split(","))
        for i, style in enumerate(base64.b64decode(encoded)):
            if style:
                out[(cx * size + i % size, cy * size + i // size)] = style
    return out


# ---------------------------------------------------------------- player safety


def test_secret_doors_are_walls_for_players():
    edges = json.dumps({"1,1,h": {"kind": "door", "secret": True}, "2,1,h": {"kind": "door", "locked": True}})
    seen = player_edges(edges)
    assert seen["1,1,h"] == {"kind": "wall"}
    assert seen["2,1,h"] == {"kind": "door", "locked": True}


def test_room_notes_never_reach_players():
    settings = {
        "rooms": [
            {"anchor": "0,0", "number": 1, "name": "Crypt", "notes": "Trap!", "encounter": "3 ghouls", "show": True},
            {"anchor": "5,5", "number": 2, "name": "Secret vault", "notes": "Gold", "show": False},
        ],
        "town": True,
    }
    public = public_settings(settings, dm=False)
    assert public["rooms"] == [{"anchor": "0,0", "number": 1, "name": "Crypt", "show": True}]
    assert public["town"] is True
    # The DM keeps everything
    assert public_settings(settings, dm=True) is settings


# ---------------------------------------------------------------- painting


def test_painting_and_erasing_cells_across_chunks():
    cells = _apply_cell_changes(EMPTY_CELLS, [[0, 0, 1], [15, 15, 2], [16, 0, 3], [-1, -1, 4]])
    assert cells_of(cells) == {(0, 0): 1, (15, 15): 2, (16, 0): 3, (-1, -1): 4}
    # Erasing the only square of a chunk drops the chunk
    cells = _apply_cell_changes(cells, [[16, 0, 0], [-1, -1, 0]])
    assert cells_of(cells) == {(0, 0): 1, (15, 15): 2}
    assert set(json.loads(cells)["chunks"]) == {"0,0"}


def test_edge_changes_add_replace_and_remove():
    edges = _apply_edge_changes("{}", [["1,1,h", {"kind": "wall"}], ["2,2,v", {"kind": "door"}]])
    edges = _apply_edge_changes(edges, [["1,1,h", {"kind": "window"}], ["2,2,v", None]])
    assert json.loads(edges) == {"1,1,h": {"kind": "window"}}


# ---------------------------------------------------------------- input checks


def test_cell_changes_are_checked():
    assert _validate_cell_changes([[1, 2, 3]]) == [[1, 2, 3]]
    assert _validate_cell_changes([[1, 2]]) is None
    assert _validate_cell_changes([[1, 2, True]]) is None
    assert _validate_cell_changes([[1, 2, 999]]) is None
    assert _validate_cell_changes([[10**9, 0, 1]]) is None
    assert _validate_cell_changes("nope") is None


def test_edge_changes_are_cleaned():
    out = _validate_edge_changes([["1,2,h", {"kind": "door", "locked": True, "dc": 15, "secret": True, "evil": 1}]])
    assert out == [["1,2,h", {"kind": "door", "locked": True, "dc": 15, "secret": True}]]
    # Only doors can be secret; silly DCs are dropped
    assert _validate_edge_changes([["1,2,h", {"kind": "wall", "secret": True, "dc": 99}]]) == [
        ["1,2,h", {"kind": "wall"}]
    ]
    assert _validate_edge_changes([["bad key", {"kind": "wall"}]]) is None
    assert _validate_edge_changes([["1,2,h", {"kind": "lava"}]]) is None


def test_settings_are_checked():
    assert _validate_settings({"town": True, "size": {"x": 0, "y": 0, "w": 30, "h": 30}}) == {
        "town": True,
        "size": {"x": 0, "y": 0, "w": 30, "h": 30},
    }
    assert _validate_settings({"size": None}) == {"size": None}
    assert _validate_settings({"size": {"x": 0, "y": 0, "w": 2, "h": 30}}) is None
    assert _validate_settings({"town": "yes"}) is None
    assert _validate_settings({"links": [{"cell": "1,2", "to": "Upstairs", "kind": "up", "x": 1}]}) == {
        "links": [{"cell": "1,2", "to": "Upstairs", "kind": "up"}]
    }
    assert _validate_settings({"links": [{"cell": "1,2", "to": "", "kind": "up"}]}) is None
    # Sun values are clamped into range
    assert _validate_settings({"sun": {"enabled": True, "angle": 400, "length": 99}}) == {
        "sun": {"enabled": True, "angle": 40, "length": 6.0}
    }


def test_terrain_ids_have_their_own_limit():
    assert _validate_cell_changes([[0, 0, 16]], max_value=32) == [[0, 0, 16]]
    assert _validate_cell_changes([[0, 0, 33]], max_value=32) is None
