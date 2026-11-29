# Mods

PlanarAlly mods used by this campaign. They are built and loaded automatically in Codespaces
(see `.devcontainer/setup.sh` and `.devcontainer/start.sh`).

| Folder | Mod | Source |
| --- | --- | --- |
| `packages/dnd-5e-srd` | SRD 5.1 content and 5e character rules | [Kruptein/planarally-mods](https://github.com/Kruptein/planarally-mods) @ `a5970fe` |
| `packages/dnd-5e-srd-2024` | SRD 5.2 (2024 rules) content, converted from 5e-bits/5e-database | ours (see its README) |
| `packages/dnd-5e-char-sheet` | 5e character sheet | [Kruptein/planarally-mods](https://github.com/Kruptein/planarally-mods) @ `a5970fe` (we added `mod.toml`) |

**Local changes to `dnd-5e-srd`:** `INCLUDE_SRD_51_CHARACTER_OPTIONS = false` in `src/compendium.ts` hides the
2014 classes, races, backgrounds, items and spells, and class spellcasting gained the 2024 `preparedSpells` and
`slots` tables (`src/types/class.ts`, `src/character/spellcasting.ts`).

**Local changes to `dnd-5e-char-sheet`:** a beginner-friendly simple view (`src/ui/SimpleSheet.vue`) is now the
default; the original pages sit behind its "Advanced view" button (`src/ui/CharacterSheet.vue`). `src/main.ts` loads
the Fredoka and Nunito fonts for it.

The mod code is MIT licensed (see the upstream repository). The SRD content is used under CC-BY-4.0;
attribution is in each package's `LICENSE.md`.

## Building by hand

```bash
cd mods
pnpm install
pnpm -r build
```
