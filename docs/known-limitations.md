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

## Not tested yet

- Uploaded wall and background images in the Map Builder.
- A token hidden inside a room the players remember.
- Campaign export and import with Map Builder data, NPCs and saved libraries.
- Several DMs editing the same floor at the same time.
- Browsers other than Chrome/Edge (Firefox, Safari).

## Performance (measured)

- A 100 × 100 Map Builder floor (8,300 squares, 100 rooms) draws at 60 fps while editing and after publishing, and bakes in under a second (headless Chrome in the cloud workspace). Real browsers and slower computers may differ.
