"""Converts the 2024 SRD monsters of 5e-bits/5e-database into the compact list the "Add NPC" window uses.

Usage: python3 client/scripts/convert-monsters.py <5e-database>/src/2024/en/5e-SRD-Monsters.json

Writes client/src/game/npc/monsters.json. The output is committed, so the client builds without the database.
See client/src/game/npc/LICENSE.md for the licence of the data.
"""

import json
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "src" / "game" / "npc" / "monsters.json"

ABILITIES = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"]


def cr_text(cr: float) -> str:
    return {0.125: "1/8", 0.25: "1/4", 0.5: "1/2"}.get(cr, str(int(cr)) if cr == int(cr) else str(cr))


def speed_text(speed: dict) -> str:
    parts = []
    for kind, value in speed.items():
        if kind == "hover":
            continue
        parts.append(str(value) if kind == "walk" else f"{kind.capitalize()} {value}")
    if speed.get("hover"):
        parts.append("(hover)")
    return ", ".join(parts)


def senses_text(senses: dict) -> str:
    parts = []
    for kind, value in senses.items():
        if kind == "passive_perception":
            continue
        parts.append(f"{kind.replace('_', ' ').capitalize()} {value}")
    parts.append(f"Passive Perception {senses.get('passive_perception', 10)}")
    return "; ".join(parts)


def bonus(value: int) -> str:
    return f"+{value}" if value >= 0 else str(value)


def entries(items: list | None) -> list:
    out = []
    for item in items or []:
        name = item["name"]
        usage = item.get("usage")
        if usage:
            if usage.get("type") == "per day":
                name += f" ({usage['times']}/Day)"
            elif usage.get("type") == "recharge on roll":
                name += f" (Recharge {usage.get('min_value', 6)}{'–6' if usage.get('min_value', 6) < 6 else ''})"
        entry = {"name": name, "desc": item.get("desc", "")}
        if "attack_bonus" in item:
            entry["hit"] = item["attack_bonus"]
        damage = [d["damage_dice"] for d in item.get("damage", []) if isinstance(d, dict) and "damage_dice" in d]
        if damage:
            entry["dmg"] = damage
        out.append(entry)
    return out


def convert(m: dict) -> dict:
    saves, skills = [], []
    for p in m.get("proficiencies", []):
        name = p["proficiency"]["name"]
        if name.startswith("Saving Throw: "):
            saves.append(f"{name[14:].capitalize()} {bonus(p['value'])}")
        elif name.startswith("Skill: "):
            skills.append(f"{name[7:]} {bonus(p['value'])}")
    ac = m["armor_class"][0]
    out = {
        "id": m["index"],
        "name": m["name"],
        "size": m["size"],
        "type": m["type"],
        "alignment": m.get("alignment", ""),
        "ac": ac["value"],
        "hp": m["hit_points"],
        "hpRoll": m.get("hit_points_roll") or m.get("hit_dice", ""),
        "speed": speed_text(m.get("speed", {})),
        "abilities": [m[a] for a in ABILITIES],
        "saves": ", ".join(saves),
        "skills": ", ".join(skills),
        "vulnerabilities": ", ".join(m.get("damage_vulnerabilities", [])),
        "resistances": ", ".join(m.get("damage_resistances", [])),
        "immunities": ", ".join(
            m.get("damage_immunities", []) + [c["name"] for c in m.get("condition_immunities", [])]
        ),
        "senses": senses_text(m.get("senses", {})),
        "languages": m.get("languages", "") or "None",
        "cr": cr_text(m["challenge_rating"]),
        "xp": m.get("xp", 0),
        "traits": entries(m.get("special_abilities")),
        "actions": entries(m.get("actions")),
        "bonusActions": entries(m.get("bonus_actions")),
        "reactions": entries(m.get("reactions")),
        "legendary": entries(m.get("legendary_actions")),
    }
    # Leave out empty fields to keep the file small
    return {k: v for k, v in out.items() if v not in ("", [], None)}


def main() -> None:
    monsters = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    out = [convert(m) for m in monsters]
    out.sort(key=lambda m: m["name"])
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"Wrote {len(out)} monsters to {OUT}")


if __name__ == "__main__":
    main()
