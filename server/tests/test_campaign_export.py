"""Campaign export/import keeps everything a campaign needs.

These tests copy a small campaign from one empty database to another with the same
code the export and import use, then check that nothing was lost on the way.

Run from the server folder: uv run pytest
"""

import json
import uuid
from pathlib import Path

import pytest
from playhouse.sqlite_ext import SqliteExtDatabase

import src.db.all  # noqa: F401  (loads the models in the same order as the app)
from src.db.all import ALL_MODELS, ALL_NORMAL_MODELS
from src.db.models.circular_token import CircularToken
from src.db.models.floor import Floor
from src.db.models.floor_grid import FloorGrid
from src.db.models.initiative import Initiative
from src.db.models.layer import Layer
from src.db.models.location import Location
from src.db.models.location_options import LocationOptions
from src.db.models.room import Room
from src.db.models.room_data_block import RoomDataBlock
from src.db.models.shape import Shape
from src.db.models.shape_custom_data import ShapeCustomData
from src.db.models.shape_data_block import ShapeDataBlock
from src.db.models.user import User
from src.db.models.user_options import UserOptions
from src.export.campaign import CampaignMigrator


def make_db(path: Path) -> SqliteExtDatabase:
    db = SqliteExtDatabase(path)
    with db.bind_ctx(ALL_MODELS):
        db.create_tables(ALL_NORMAL_MODELS)
    return db


def make_user(name: str) -> User:
    user = User.create(name=name, password_hash="x", default_options=UserOptions.create())
    return user


@pytest.fixture
def campaign(tmp_path: Path):
    """A one-floor campaign with a character token, an NPC, a turn order and a saved template."""
    source = make_db(tmp_path / "source.sqlite")
    with source.bind_ctx(ALL_MODELS):
        dm = make_user("dm")
        room = Room.create(name="Campaign", creator=dm, default_options=LocationOptions.create())
        location = Location.create(room=room, name="Village", index=0)
        floor = Floor.create(location=location, index=0, name="ground")
        FloorGrid.create(
            floor=floor,
            cells='{"chunkSize": 16, "chunks": {}}',
            edges="{}",
            settings=json.dumps({"rooms": [{"anchor": "0,0", "number": 1, "name": "Inn"}]}),
            terrain='{"chunkSize": 16, "chunks": {"0,0": "AQ=="}}',
            published_terrain='{"chunkSize": 16, "chunks": {"0,0": "AQ=="}}',
        )
        layer = Layer.create(floor=floor, name="tokens", type_="normal", index=0)

        hero_id = str(uuid.uuid4())
        Shape.create(uuid=hero_id, layer=layer, type_="circulartoken", x=0, y=0, index=0, name="Elara")
        CircularToken.create(shape=hero_id, radius=25, text="EB", font="Arial")
        ShapeCustomData.create(
            shape=hero_id, source="dnd-5e", prefix="/abilities/scores", name="strength", kind="number", value="16"
        )
        ShapeCustomData.create(
            shape=hero_id, source="dnd-5e", prefix="/combat", name="armorClass", kind="dice-expression", value='"15"'
        )

        npc_id = str(uuid.uuid4())
        Shape.create(
            uuid=npc_id,
            layer=layer,
            type_="circulartoken",
            x=50,
            y=0,
            index=1,
            name="Wall art",
            options=json.dumps([["svgAsset", "ab12cd34"]]),
        )
        CircularToken.create(shape=npc_id, radius=25, text="IN", font="Arial")
        ShapeDataBlock.create(shape=npc_id, source="npc", name="stats", data='{"name": "Innkeeper"}')

        Initiative.create(
            location=location,
            round=1,
            turn=0,
            sort=0,
            data=json.dumps(
                [
                    {"shape": hero_id, "initiative": 15, "isGroup": False},
                    {"shape": npc_id, "initiative": 9, "isGroup": False},
                ]
            ),
        )
        RoomDataBlock.create(
            room=room,
            source="mapBuilder",
            name="library",
            data=json.dumps({"templates": [{"id": "t", "props": [{"asset": {"assetId": 999, "fileHash": "x"}}]}]}),
        )

    target = make_db(tmp_path / "target.sqlite")
    with target.bind_ctx(ALL_MODELS):
        new_dm = make_user("dm")

    migrator = CampaignMigrator("import", source, target)
    migrator.user_mapping[dm.id] = new_dm.id
    with source.bind_ctx(ALL_MODELS):
        room = Room.get(name="Campaign")
        migrator.migrate_room(room, "Campaign copy")
        migrator.migrate_locations(room)

    return source, target, migrator, hero_id, npc_id


def test_character_sheet_values_are_copied(campaign):
    _, target, migrator, hero_id, _ = campaign
    new_hero = migrator._shape_mapping[hero_id]
    with target.bind_ctx(ALL_MODELS):
        values = {
            (d.prefix, d.name): d.value for d in ShapeCustomData.select().where(ShapeCustomData.shape == new_hero)
        }
    assert values == {("/abilities/scores", "strength"): "16", ("/combat", "armorClass"): '"15"'}


def test_turn_order_points_at_the_copied_tokens(campaign):
    _, target, migrator, hero_id, npc_id = campaign
    with target.bind_ctx(ALL_MODELS):
        entries = json.loads(Initiative.get().data)
        shapes_in_target = {s.uuid for s in Shape.select()}
    assert [e["shape"] for e in entries] == [
        str(migrator._shape_mapping[hero_id]),
        str(migrator._shape_mapping[npc_id]),
    ]
    assert all(e["shape"] in shapes_in_target for e in entries)
    assert [e["initiative"] for e in entries] == [15, 9]


def test_map_builder_drawing_terrain_and_rooms_are_copied(campaign):
    _, target, _, _, _ = campaign
    with target.bind_ctx(ALL_MODELS):
        grid = FloorGrid.get()
    assert json.loads(grid.settings)["rooms"][0]["name"] == "Inn"
    assert grid.terrain == grid.published_terrain == '{"chunkSize": 16, "chunks": {"0,0": "AQ=="}}'


def test_npc_stats_and_libraries_are_copied(campaign):
    _, target, migrator, _, npc_id = campaign
    with target.bind_ctx(ALL_MODELS):
        block = ShapeDataBlock.get(ShapeDataBlock.shape == migrator._shape_mapping[npc_id])
        library = RoomDataBlock.get(RoomDataBlock.source == "mapBuilder")
    assert json.loads(block.data)["name"] == "Innkeeper"
    # The template pointed at an image that doesn't exist: it is left alone rather than dropped
    assert json.loads(library.data)["templates"][0]["props"][0]["asset"]["assetId"] == 999


def test_uploaded_wall_images_are_packed(campaign):
    _, _, migrator, _, _ = campaign
    assert "ab12cd34" in migrator.extra_file_hashes


def test_each_token_is_copied_once(campaign):
    source, target, migrator, hero_id, _ = campaign
    # Asking again (as characters and markers do) must return the same copy, not make a second one
    first = migrator._shape_mapping[hero_id]
    with source.bind_ctx(ALL_MODELS):
        again = migrator.migrate_shape(uuid.UUID(hero_id))
    assert again == first
    with target.bind_ctx(ALL_MODELS):
        assert Shape.select().count() == 2


# ---------------------------------------------------------------- old saves


def test_save_from_before_the_map_builder_upgrades(tmp_path: Path):
    """A save made before the Map Builder (format 124) upgrades to the current format
    and ends up with the same floor_grid columns as a brand new save."""
    from src.db.models.constants import Constants
    from src.save import SAVE_VERSION, upgrade_save

    fresh = make_db(tmp_path / "fresh.sqlite")
    expected = {row[1] for row in fresh.execute_sql('PRAGMA table_info("floor_grid")')}

    old = make_db(tmp_path / "old.sqlite")
    old.execute_sql('DROP TABLE "floor_grid"')
    with old.bind_ctx(ALL_MODELS):
        Constants.create(save_version=124, secret_token=b"x", api_token="x")
        dm = make_user("dm")
        room = Room.create(name="Old campaign", creator=dm, default_options=LocationOptions.create())
        location = Location.create(room=room, name="Old map", index=0)
        floor = Floor.create(location=location, index=0, name="ground")

    upgrade_save(old, is_import=True)

    # (column order differs, which doesn't matter)
    assert {row[1] for row in old.execute_sql('PRAGMA table_info("floor_grid")')} == expected
    with old.bind_ctx(ALL_MODELS):
        assert Constants.get().save_version == SAVE_VERSION
        # The upgraded save can hold a Map Builder drawing on the old floor
        grid = FloorGrid.create(floor=floor, cells="{}", edges="{}")
        assert json.loads(FloorGrid.get_by_id(grid.id).terrain) == {"chunkSize": 16, "chunks": {}}
