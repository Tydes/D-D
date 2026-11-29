# Mods

PlanarAlly mods used by this campaign. They are built and loaded automatically in Codespaces
(see `.devcontainer/setup.sh` and `.devcontainer/start.sh`).

| Folder | Mod | Source |
| --- | --- | --- |
| `packages/dnd-5e-srd` | SRD 5.1 content and 5e character rules | [Kruptein/planarally-mods](https://github.com/Kruptein/planarally-mods) @ `a5970fe` |
| `packages/dnd-5e-char-sheet` | 5e character sheet | [Kruptein/planarally-mods](https://github.com/Kruptein/planarally-mods) @ `a5970fe` (we added `mod.toml`) |

The mod code is MIT licensed (see the upstream repository). The SRD content is used under CC-BY-4.0;
attribution is in each package's `LICENSE.md`.

## Building by hand

```bash
cd mods
pnpm install
pnpm -r build
```
