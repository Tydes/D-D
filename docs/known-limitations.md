# Known limitations

Things that work differently from what you might expect, or aren't done yet. Last checked: December 2026 (Phase 8b).

## Map Builder

- **Room labels for players** only show once the room has been seen: they're drawn under the fog, like the room itself.
- **Hex grids:** the Map Builder only works on square grids.
- **Stair and ladder links** are stored by floor name. Renaming a floor updates them automatically, but deleting a floor leaves its links pointing at a floor that no longer exists (the badge stays; taking it does nothing).
- **Templates and My stamps** are saved with the campaign. My stamps point at images in the DM's own asset library, so they only work for that DM account.
- **Painted ground (terrain)** isn't included when you copy, cut, paste or save a selection as a template, and stamps don't carry any. It's only a look: it never blocks movement or sight.
- **Explored memory** (what players remember of a map) is only kept for Map Builder squares, not for hand-drawn maps.

## NPCs

- Initiative is d20 + DEX. Monsters with a different initiative bonus in the 2024 stat blocks need their roll adjusted by hand.
- Multiattack isn't automated: roll each attack from its own button.
- Spellcasting monsters show their spells as text; there are no spell buttons.
- Players only see an NPC's health word in the turn bar, when it's that NPC's turn.

## Players and connecting

- **Game night:** port 8000 stays private, so players outside the Codespace can't join yet. This is Phase 10.
- The **minimap** for players only shows squares they've explored (Map Builder maps) and their own tokens.

## Saving, export and import

- Everything is saved on the server as you go. A server crash or Codespace restart a moment after a change keeps that change (tested by killing the server half a second after placing tokens). The one thing that waits a few seconds before saving is players' **explored memory**.
- **Campaign export/import** (dashboard → Export, and New game → Import) keeps maps, Map Builder drawings and painted ground, rooms, stairs, markers, tokens, character sheets, NPC stats and health, the turn order, notes, My NPCs, and templates and My stamps.
- **Players on import:** a player who already has an account with the **same name** on the server keeps their tokens and character sheets. Anyone else has to be invited again, and their tokens need giving back to them (Edit token → Access).
- **Accounts aren't exported:** an export never contains passwords.
- **Saves from before the Map Builder** (save format 124 or older) upgrade automatically when the server starts, and a backup of the old save is kept in `server/save_backups/`.

## Not tested yet

- Uploaded wall and background images in the Map Builder.
- A token hidden inside a room the players remember.
- Several DMs editing the same floor at the same time.
- Browsers other than Chrome/Edge (Firefox, Safari).

## Performance (measured)

- A 100 × 100 Map Builder floor (8,300 squares, 100 rooms) draws at 60 fps while editing and after publishing, and bakes in under a second (headless Chrome in the cloud workspace). Real browsers and slower computers may differ.
