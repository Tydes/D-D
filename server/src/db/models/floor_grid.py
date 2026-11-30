import json
from typing import Any, cast

from peewee import BooleanField, ForeignKeyField, IntegerField, TextField

from ..base import BaseDbModel
from .floor import Floor

EMPTY_CELLS = '{"chunkSize": 16, "chunks": {}}'
EMPTY_EDGES = "{}"


class FloorGrid(BaseDbModel):
    """
    Map Builder data for one floor.

    `cells` / `edges` are the DM's working copy (draft).
    `published_cells` / `published_edges` are what players see; they are updated when the DM bakes.

    cells: JSON {"chunkSize": 16, "chunks": {"cx,cy": "<base64 of chunkSize*chunkSize bytes>"}}
           each byte is a floor style id, 0 = empty
    edges: JSON {"x,y,h|v": {"kind": "wall" | "door" | "window", "locked"?: bool}}
    """

    id: int

    floor = cast(Floor, ForeignKeyField(Floor, backref="grids", on_delete="CASCADE", unique=True))
    cell_size = cast(int, IntegerField(default=50))
    cells = cast(str, TextField(default=EMPTY_CELLS))
    edges = cast(str, TextField(default=EMPTY_EDGES))
    published_cells = cast(str, TextField(default=EMPTY_CELLS))
    published_edges = cast(str, TextField(default=EMPTY_EDGES))
    editing = cast(bool, BooleanField(default=False))
    # {"player name": <cells JSON, style 1 = explored>}: squares each player has seen (explored memory)
    explored = cast(str, TextField(default="{}"))
    # Floor-level Map Builder settings, e.g. {"sun": {"enabled": true, "angle": 135, "length": 1.5}}
    settings = cast(str, TextField(default="{}"))

    def as_dict(self, *, include_draft: bool, player_name: str | None = None) -> dict[str, Any]:
        data: dict[str, Any] = {
            "floor": self.floor.name,
            "cellSize": self.cell_size,
            "publishedCells": json.loads(self.published_cells),
            "publishedEdges": json.loads(self.published_edges),
            "editing": self.editing,
            "settings": json.loads(self.settings or "{}"),
        }
        if player_name is not None:
            data["explored"] = json.loads(self.explored or "{}").get(player_name, json.loads(EMPTY_CELLS))
        if include_draft:
            data["cells"] = json.loads(self.cells)
            data["edges"] = json.loads(self.edges)
        return data
