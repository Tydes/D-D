# SRD 5.2 (2024 rules)

Registers the 2024 SRD content in the `dnd-5e` compendium format, so the SRD mod's character rules and the
5e character sheet offer 2024 classes, species, backgrounds, spells and equipment.

The SRD 5.1 mod in this repository has `INCLUDE_SRD_51_CHARACTER_OPTIONS = false` in `src/compendium.ts`, so only
the 2024 options show up. It also gained two 2024 fields on class spellcasting: `preparedSpells` (a fixed table) and
`slots` (the class's own slot table).

## Regenerating the data

`src/data/generated.json` is generated and committed. To rebuild it from a newer 5e-database:

```bash
git clone --depth 1 https://github.com/5e-bits/5e-database /tmp/5e-database
python3 scripts/convert.py /tmp/5e-database/src/2024/en
```

## Known gaps

These are kept as feature text only, for now: weapon mastery, fighting styles and other feat choices,
expertise, species lineage spells, class resources (e.g. Rage uses), and subclass spells.
