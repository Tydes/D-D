#!/usr/bin/env python3
"""Converts the 2024 SRD data of 5e-bits/5e-database into compendium entries for the `dnd-5e` system.

Usage: python3 scripts/convert.py <path to 5e-database>/src/2024/en

Writes src/data/generated.json. The output is committed, so the mod builds without the database.
Re-run it when 5e-database publishes fixes.
"""

import json
import re
import sys
from pathlib import Path

SRC = Path(sys.argv[1])
OUT = Path(__file__).resolve().parent.parent / "src" / "data" / "generated.json"
SOURCE = "SRD 5.2"
SYSTEM = "dnd-5e"


def load(name):
    return json.loads((SRC / f"5e-SRD-{name}.json").read_text(encoding="utf-8"))


ABILITIES = {
    "str": "strength",
    "dex": "dexterity",
    "con": "constitution",
    "int": "intelligence",
    "wis": "wisdom",
    "cha": "charisma",
}
LEVEL_NAMES = ["Cantrip", "1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th"]
WEAPON_PROPERTIES = {"ammunition", "finesse", "heavy", "light", "loading", "reach", "thrown", "two-handed", "versatile"}
# Standard languages a 2024 character picks two of, besides Common (sign language has no entry in the SRD mod)
STANDARD_LANGUAGES = ["draconic", "dwarvish", "elvish", "giant", "gnomish", "goblin", "halfling", "orc"]
FULL_CASTERS = {"bard", "cleric", "druid", "sorcerer", "wizard"}
HALF_CASTERS = {"paladin", "ranger"}
GEAR_GROUPS = {
    "arcane-foci": "Arcane focus",
    "druidic-foci": "Druidic focus",
    "holy-symbols": "Holy symbol",
    "musical-instruments": "Musical instrument",
    "artisans-tools": "Artisan's tools",
    "gaming-sets": "Gaming set",
}
SKILLS = [s["index"] for s in load("Skills")]

# Compendium refs are `<mod>/<id>`, so a spell and an item with the same id would overwrite each other
# (e.g. the Shield spell and the shield). Such items get a suffix, everywhere they are referenced.
SPELL_IDS = {s["index"] for s in load("Spells")}


def item_id(index):
    return f"{index}-item" if index in SPELL_IDS else index

equipment = load("Equipment")
items_by_index = {e["index"]: e for e in equipment}
categories = {c["index"]: c for c in load("Equipment-Categories")}
features = {f["index"]: f for f in load("Features")}
traits = {t["index"]: t for t in load("Traits")}
feats = {f["index"]: f for f in load("Feats")}
levels = load("Levels")


def text(value):
    if value is None:
        return ""
    if isinstance(value, list):
        return "\n\n".join(text(v) for v in value)
    # 5e-database separates paragraphs with single newlines (sometimes indented), which Markdown would join
    return re.sub(r"\n[ \t]*\n?[ \t]*", "\n\n", str(value).strip())


def entry(id_, name, kind, data, body, **extra):
    result = {"id": id_, "name": name, "body": body}
    result.update({k: v for k, v in extra.items() if v is not None})
    if kind is not None:
        result["schema"] = {"system": SYSTEM, "kind": kind, "data": data}
    return result


def strip_prefix(index, prefix):
    return index[len(prefix):] if index.startswith(prefix) else None


# ITEMS


def weapon(e, cats):
    data = {
        "type": "weapon",
        "category": "martial" if "martial-weapons" in cats else "simple",
        "range": "ranged" if "ranged-weapons" in cats else "melee",
        "properties": [p["index"] for p in e.get("properties", []) if p["index"] in WEAPON_PROPERTIES],
    }
    damage = e.get("damage")
    if damage:
        data["damage"] = damage["damage_dice"]
        data["damageType"] = damage["damage_type"]["name"].lower()
    if e.get("two_handed_damage"):
        data["versatile"] = e["two_handed_damage"]["damage_dice"]
    distance = e.get("throw_range") or (e.get("range") if data["range"] == "ranged" else None)
    if distance and "long" in distance:
        data["distance"] = {"normal": distance["normal"], "long": distance["long"]}
    if e.get("ammunition"):
        data["ammunition"] = item_id(e["ammunition"]["index"])
    return data


def armor(e, cats):
    if "shields" in cats:
        category = "shield"
    elif "heavy-armor" in cats:
        category = "heavy"
    elif "medium-armor" in cats:
        category = "medium"
    else:
        category = "light"
    ac = e["armor_class"]
    data = {"type": "armor", "category": category, "armorClass": ac["base"]}
    if category != "shield":
        if not ac.get("dex_bonus"):
            data["dexterityCap"] = 0
        elif ac.get("max_bonus") is not None:
            data["dexterityCap"] = ac["max_bonus"]
    if e.get("str_minimum"):
        data["strength"] = e["str_minimum"]
    if e.get("stealth_disadvantage"):
        data["stealthDisadvantage"] = True
    return data


def convert_item(e):
    cats = {c["index"] for c in e["equipment_categories"]}
    if "weapons" in cats:
        data, path = weapon(e, cats), ["Weapons"]
    elif "armor" in cats:
        data, path = armor(e, cats), ["Armor"]
    elif "equipment-packs" in cats:
        data = {
            "type": "pack",
            "contents": [{"item": item_id(c["item"]["index"]), "quantity": c["quantity"]} for c in e.get("contents", [])],
        }
        path = ["Equipment Packs"]
    else:
        kind = "tool" if "tools" in cats else "ammunition" if "ammunition" in cats else "gear"
        data = {"type": kind}
        for cat, group in GEAR_GROUPS.items():
            if cat in cats:
                data["group"] = group
        path = ["Tools"] if kind == "tool" else ["Adventuring Gear"]
    data["name"] = e["name"]
    data["source"] = SOURCE
    if e.get("cost"):
        data["cost"] = {"amount": e["cost"]["quantity"], "unit": e["cost"]["unit"]}
    if e.get("weight") is not None:
        data["weight"] = e["weight"]
    lines = []
    if e.get("mastery"):
        lines.append(f"**Mastery:** {e['mastery']['name']}")
    if e.get("description"):
        lines.append(text(e["description"]))
    group = {"category": data.get("category", data["type"]).title()} if data["type"] in ("weapon", "armor") else None
    return entry(item_id(e["index"]), e["name"], "item", data, "\n\n".join(lines), path=path, group=group)


# STARTING EQUIPMENT


def choice_ids(option_set):
    """Every item id a choice can pick, flattening nested choices and equipment categories."""
    kind = option_set.get("option_set_type")
    if kind == "equipment_category":
        ids = [i["index"] for i in categories[option_set["equipment_category"]["index"]]["equipment"]]
        return [item_id(i) for i in ids if i in items_by_index]
    ids = []
    for option in option_set.get("options", []):
        if option["option_type"] == "choice":
            ids += choice_ids(option["choice"]["from"])
        elif option["option_type"] in ("reference", "counted_reference"):
            ref = option.get("item") or option.get("of")
            if ref["index"] in items_by_index:
                ids.append(item_id(ref["index"]))
    return ids


def grant(option):
    kind = option["option_type"]
    if kind == "money":
        return [{"coins": option["count"], "unit": option["unit"]}]
    if kind == "counted_reference":
        ref = option["of"]
        count = option.get("count", 1)
        if "/equipment-categories/" in ref["url"]:
            ids = [item_id(i["index"]) for i in categories[ref["index"]]["equipment"] if i["index"] in items_by_index]
            return [{"from": ids, "quantity": count} if count != 1 else {"from": ids}]
        if ref["index"] not in items_by_index:
            return [{"custom": ref["name"], "quantity": count}]
        result = {"item": item_id(ref["index"])}
        if count != 1:
            result["quantity"] = count
        return [result]
    if kind == "multiple":
        return [g for item in option["items"] for g in grant(item)]
    if kind == "choice":
        return [{"from": choice_ids(option["choice"]["from"])}]
    raise ValueError(f"Unknown equipment option {option}")


def starting_equipment(options):
    lines = []
    for line in options or []:
        choices = [grant(o) for o in line["from"]["options"]]
        lines.append({"text": line["desc"], "options": choices})
    return lines


# CLASSES


def proficiency_grants(profs):
    armor, weapons, tools, saves = [], [], [], []
    for p in profs:
        index = p["index"]
        if index == "all-armor":
            armor += ["light-armor", "medium-armor", "heavy-armor"]
        elif index in ("light-armor", "medium-armor", "heavy-armor", "shields"):
            armor.append(index)
        elif index in ("simple-weapons", "martial-weapons"):
            weapons.append(index)
        elif strip_prefix(index, "saving-throw-"):
            saves.append(ABILITIES[strip_prefix(index, "saving-throw-")])
        elif strip_prefix(index, "skill-"):
            continue
        elif index in items_by_index:
            (weapons if "weapons" in {c["index"] for c in items_by_index[index]["equipment_categories"]} else tools).append(item_id(index))
        elif strip_prefix(index, "tool-") and strip_prefix(index, "tool-") in items_by_index:
            tools.append(item_id(strip_prefix(index, "tool-")))
        else:
            # Outside the compendium, e.g. "Martial weapons that have the Light property": kept as its name
            weapons.append(p["name"])
    return armor, weapons, tools, saves


def skill_choice(choice_id, choice):
    picks = []
    for option in choice["from"]["options"]:
        ref = option.get("item", {}).get("index", "")
        skill = strip_prefix(ref, "skill-")
        if skill:
            picks.append(skill)
    if not picks:
        return None
    result = {"id": choice_id, "count": choice["choose"]}
    if sorted(picks) != sorted(SKILLS):
        result["from"] = picks
    return result


def asi_level(level):
    return {
        "level": level,
        "features": [],
        "grants": {"abilityIncreases": [{"id": f"asi-{level}", "count": 2, "amount": 1, "repeat": True}]},
    }


def feature_trait(index):
    f = features[index]
    return {"name": f["name"], "description": text(f.get("description") or f.get("desc"))}


def class_levels(class_index, subclass_index=None):
    result = []
    rows = [
        l
        for l in levels
        if l.get("class", {}).get("index") == class_index
        and (l.get("subclass", {}) or {}).get("index") == subclass_index
    ]
    if subclass_index is not None:
        rows = [l for l in levels if (l.get("subclass") or {}).get("index") == subclass_index]
    for row in sorted(rows, key=lambda l: l["level"]):
        level = {"level": row["level"], "features": []}
        for ref in row.get("features", []):
            if ref["index"] not in features:
                continue
            trait = feature_trait(ref["index"])
            if trait["name"] == "Ability Score Improvement":
                level = {**asi_level(row["level"]), "features": level["features"]}
                trait["description"] = (
                    "Increase one ability score by 2, or two ability scores by 1 (to a maximum of 20). "
                    "You can take a feat you qualify for instead, if your DM allows it."
                )
            level["features"].append(trait)
        if level["features"] or level.get("grants"):
            result.append(level)
    if subclass_index is not None and not result:
        # Some subclasses only list their features in Features.json
        by_level = {}
        for f in features.values():
            if (f.get("subclass") or {}).get("index") == subclass_index:
                n = int(f["level"]["index"].rsplit("-", 1)[1])
                by_level.setdefault(n, []).append(feature_trait(f["index"]))
        result = [{"level": n, "features": fs} for n, fs in sorted(by_level.items())]
    return result


def spellcasting(class_index, ability_ref):
    rows = sorted(
        (l for l in levels if l.get("class", {}).get("index") == class_index and not l.get("subclass")),
        key=lambda l: l["level"],
    )
    casting = [r.get("spellcasting") or {} for r in rows]
    if class_index in FULL_CASTERS:
        progression = "full"
    elif class_index in HALF_CASTERS:
        progression = "half"
    else:
        progression = "pact"
    data = {
        "ability": ABILITIES[ability_ref["index"]],
        "progression": progression,
        "preparation": "spellbook" if class_index == "wizard" else "prepared",
        "preparedSpells": [c.get("prepared_spells", 0) for c in casting],
    }
    cantrips = [c.get("cantrips_known", 0) for c in casting]
    if any(cantrips):
        data["cantripsKnown"] = cantrips
    if progression != "pact":
        data["slots"] = [[c.get(f"spell_slots_level_{n}", 0) for n in range(1, 10)] for c in casting]
    if class_index == "wizard":
        # Six spells in the spellbook at level 1 and two more each level
        data["spellsKnown"] = [6 + 2 * i for i in range(20)]
    return data


def class_body(c, levels_):
    lines = []
    for level in levels_:
        for f in level["features"]:
            lines.append(f"**{f['name']} (level {level['level']}).** {f['description']}")
    return "\n\n".join(lines)


def convert_class(c):
    armor, weapons, tools, saves = proficiency_grants(c.get("proficiencies", []))
    saves = saves or [ABILITIES[s["index"]] for s in c.get("saving_throws", [])]
    skill_choices = [
        s for s in (skill_choice("skills", ch) for ch in c.get("proficiency_choices", [])) if s is not None
    ]
    levels_ = class_levels(c["index"])
    data = {
        "name": c["name"],
        "source": SOURCE,
        "hitDie": c["hit_die"],
        "savingThrows": saves,
        "skills": skill_choices,
        "subclassLevel": 3,
        "subclassTitle": f"{c['name']} Subclass",
        "equipment": starting_equipment(c.get("starting_equipment_options")),
        "levels": levels_,
    }
    if armor:
        data["armor"] = armor
    if weapons:
        data["weapons"] = weapons
    if tools:
        data["tools"] = tools
    multiclass = c.get("multi_classing", {}).get("proficiencies")
    if multiclass is not None:
        m_armor, m_weapons, m_tools, _ = proficiency_grants(multiclass)
        data["multiclass"] = {k: v for k, v in (("armor", m_armor), ("weapons", m_weapons), ("tools", m_tools)) if v}
    if c.get("spellcasting"):
        data["spellcasting"] = spellcasting(c["index"], c["spellcasting"]["spellcasting_ability"])
    equipment_text = "\n".join(f"- {line['text']}" for line in data["equipment"])
    body = f"**Hit Die:** d{c['hit_die']}\n\n**Starting Equipment.**\n\n{equipment_text}\n\n{class_body(c, levels_)}"
    return entry(c["index"], c["name"], "class", data, body, path=[c["name"]])


def convert_subclass(s):
    levels_ = class_levels(s["class"]["index"], s["index"])
    data = {"class": s["class"]["index"], "name": s["name"], "source": SOURCE, "levels": levels_}
    body = f"*{text(s.get('summary'))}*\n\n{text(s.get('description'))}\n\n{class_body(s, levels_)}"
    return entry(s["index"], s["name"], "subclass", data, body, path=[s["class"]["name"]])


# SPECIES


def trait_list(refs):
    result, darkvision = [], None
    for ref in refs:
        t = traits.get(ref["index"])
        if t is None:
            continue
        match = re.match(r"Darkvision \((\d+) ft", t["name"])
        if match:
            darkvision = int(match.group(1))
        result.append({"name": t["name"], "description": text(t.get("description") or t.get("desc"))})
    return result, darkvision


# Choices hidden in trait text that the character rules can track
SPECIES_GRANTS = {
    "elf": {"skills": [{"id": "keen-senses", "count": 1, "from": ["insight", "perception", "survival"]}]},
    "human": {"skills": [{"id": "skillful", "count": 1}]},
}


def convert_species(s):
    trait_data, darkvision = trait_list(s.get("traits", []))
    size = s.get("size") or "Medium"
    size_note = ""
    if s.get("size_options"):
        sizes = [o["size"] for o in s["size_options"]["from"]["options"]]
        size_note = f"**Size:** {' or '.join(sizes)} (chosen when you create the character)\n\n"
        size = "Medium" if "Medium" in sizes else sizes[0]
    data = {
        "name": s["name"],
        "source": SOURCE,
        "speed": s["speed"],
        "size": size,
        "traits": trait_data,
        "languages": ["common", {"id": "languages", "count": 2, "from": STANDARD_LANGUAGES}],
        **SPECIES_GRANTS.get(s["index"], {}),
    }
    if darkvision:
        data["darkvision"] = darkvision
    body = f"*{s.get('type', 'Humanoid')}* · Speed {s['speed']} ft.\n\n{size_note}" + "\n\n".join(
        f"**{t['name']}.** {t['description']}" for t in trait_data
    )
    return entry(s["index"], s["name"], "race", data, body)


def convert_subspecies(s):
    trait_data, darkvision = trait_list(s.get("traits", []))
    data = {"race": s["species"]["index"], "name": s["name"], "source": SOURCE, "traits": trait_data}
    if darkvision:
        data["darkvision"] = darkvision
    body = text(s.get("description")) + "\n\n" + "\n\n".join(f"**{t['name']}.** {t['description']}" for t in trait_data)
    return entry(s["index"], s["name"], "subrace", data, body.strip(), path=[s["species"]["name"]])


# BACKGROUNDS AND FEATS

MAGIC_INITIATE_ABILITY = {"cleric": "wisdom", "druid": "wisdom", "wizard": "intelligence"}
# The 2024 Player's Handbook gives the Sage Magic Initiate (Wizard); the SRD data leaves the list out
FEAT_NOTES = {("sage", "magic-initiate"): "Wizard"}


def feat_grants(feat_ref):
    if feat_ref["index"] != "magic-initiate":
        return {}
    spell_list = (feat_ref.get("note") or "").lower()
    if spell_list not in MAGIC_INITIATE_ABILITY:
        return {}
    return {
        "spells": [
            {"id": "magic-initiate-cantrips", "count": 2, "list": spell_list, "level": 0},
            {"id": "magic-initiate-spell", "count": 1, "list": spell_list, "level": 1},
        ],
        "spellcastingAbility": MAGIC_INITIATE_ABILITY[spell_list],
    }


def convert_background(b):
    abilities = [ABILITIES[a["index"]] for a in b.get("ability_scores", [])]
    skills = [strip_prefix(p["index"], "skill-") for p in b.get("proficiencies", []) if p["index"].startswith("skill-")]
    tools = [
        item_id(strip_prefix(p["index"], "tool-"))
        for p in b.get("proficiencies", [])
        if p["index"].startswith("tool-") and strip_prefix(p["index"], "tool-") in items_by_index
    ]
    feat_ref = dict(b["feat"]) if b.get("feat") else None
    if feat_ref and not feat_ref.get("note") and (b["index"], feat_ref["index"]) in FEAT_NOTES:
        feat_ref["note"] = FEAT_NOTES[(b["index"], feat_ref["index"])]
    feat = feats.get(feat_ref["index"]) if feat_ref else None
    feat_name = feat["name"] + (f" ({feat_ref['note']})" if feat_ref.get("note") else "") if feat else None
    data = {
        "name": b["name"],
        "source": SOURCE,
        # +2 to one and +1 to another, or +1 to all three: three +1 picks, where one ability can be picked twice
        "abilityIncreases": [{"id": "background-abilities", "count": 3, "amount": 1, "repeat": True, "from": abilities}],
        "skills": skills,
        "equipment": starting_equipment(b.get("equipment_options")),
        **feat_grants(feat_ref or {}),
    }
    if tools:
        data["tools"] = tools
    if feat:
        data["feature"] = {"name": f"Origin feat: {feat_name}", "description": text(feat.get("description"))}
    names = ", ".join(a.title() for a in abilities)
    body = "\n\n".join(
        [
            f"**Ability Scores:** {names} (+2 to one and +1 to another, or +1 to all three)",
            f"**Skills:** {', '.join(s.replace('-', ' ').title() for s in skills)}",
            f"**Feat:** {feat_name}" if feat_name else "",
            "\n".join(f"**Equipment:** {line['text']}" for line in data["equipment"]),
        ]
    ).strip()
    return entry(b["index"], b["name"], "background", data, body)


def convert_feat(f):
    lines = []
    if f.get("type"):
        lines.append(f"*{str(f['type']).title()} feat*")
    if f.get("prerequisites"):
        lines.append(f"**Prerequisite:** {text(json.dumps(f['prerequisites']) if not isinstance(f['prerequisites'], str) else f['prerequisites'])}")
    lines.append(text(f.get("description") or f.get("desc")))
    return entry(f["index"], f["name"], None, None, "\n\n".join(l for l in lines if l), group={"type": str(f.get("type", "General")).title()})


# SPELLS


def casting_time(raw):
    simple = {"Action": "1 action", "Bonus Action": "1 bonus action", "Reaction": "1 reaction"}
    return simple.get(raw, raw)


def convert_spell(s):
    school = s["school"]["name"]
    components = s.get("components", [])
    data = {
        "level": s["level"],
        "school": school,
        "castingTime": casting_time(s.get("casting_time", "")),
        "range": s.get("range", ""),
        "components": {
            "verbal": "V" in components,
            "somatic": "S" in components,
            "material": s.get("material") if "M" in components else None,
        },
        "duration": s.get("duration", ""),
        "concentration": bool(s.get("concentration")),
        "ritual": bool(s.get("ritual")),
        "classes": [c["index"] for c in s.get("classes", [])],
    }
    level_line = f"*{school} cantrip*" if s["level"] == 0 else f"*{LEVEL_NAMES[s['level']]}-level {school.lower()}*"
    if data["ritual"]:
        level_line = level_line[:-1] + " (ritual)*"
    m = data["components"]["material"]
    comp = ", ".join(x for x in ["V" if data["components"]["verbal"] else "", "S" if data["components"]["somatic"] else "", f"M ({m})" if m else ""] if x)
    stats = "\n".join(
        [
            f"**Casting Time:** {data['castingTime']}",
            f"**Range:** {data['range']}",
            f"**Components:** {comp}",
            f"**Duration:** {data['duration']}",
        ]
    )
    description = text(s.get("description") or s.get("desc"))
    higher = text(s.get("higher_level"))
    body = "\n\n".join(x for x in [level_line, stats, description, f"**Using a Higher-Level Spell Slot.** {higher}" if higher else ""] if x)
    return entry(s["index"], s["name"], "spell", data, body, group={"level": LEVEL_NAMES[s["level"]], "school": school})


# OUTPUT


def main():
    collections = [
        {"name": "Classes", "entries": [convert_class(c) for c in load("Classes")] + [convert_subclass(s) for s in load("Subclasses")]},
        {"name": "Species", "entries": [convert_species(s) for s in load("Species")] + [convert_subspecies(s) for s in load("Subspecies")]},
        {"name": "Backgrounds", "entries": [convert_background(b) for b in load("Backgrounds")]},
        {"name": "Feats", "entries": [convert_feat(f) for f in load("Feats")]},
        {"name": "Spells", "entries": [convert_spell(s) for s in load("Spells")]},
        {"name": "Equipment", "entries": [convert_item(e) for e in equipment]},
    ]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"source": SOURCE, "collections": collections}, ensure_ascii=False, indent=1), encoding="utf-8")
    for c in collections:
        print(f"{c['name']}: {len(c['entries'])}")


main()
