# Beholden code audit, 29 December 2026

Reviewed revision `23ed9c8`. All four workspaces passed type checking, lint and 2,269 tests (227 shared, 966 server, 831 player, 245 DM). Production build, build paths, payload and bundle budgets, production smoke and both Chrome acceptance suites passed. Browser reports were left unchanged.

The findings below are from tracing code and inspecting bundled data. The browser suites did not exercise these specific reproductions. Manual review sampled combat undo, player persistence, party inventory, spell lookup and projection, item spells and the DM drawers. It did not cover every file.

## High priority

1. **Staff of the Magi understates damage.** Equip the staff and compare its level-seven Fireball and Lightning Bolt with their spell descriptions. Both show 8d6 instead of 12d6. In `web-player/src/views/character/spells/CharacterItemSpellsPanel.tsx` lines 156 and 229, grouping uses the item level but damage uses the base level. The same mismatch affects stored spells. In `shared/src/srd/default_compendium_5.5e.json` both spells have only a level-three roll. Supply higher-level rolls in the compendium and pass the effective cast level into the existing selector. Test base, stored and staff casts separately.

2. **A DM can persist excess HP.** Edit a manual player at 20/20 and lower maximum HP to 10 without changing current HP. In `server/src/routes/players.ts` lines 111, 127 and 395–429 the update merges the two independently and persists 20/10. The percentage at line 144 caps at 100, concealing the excess on the bar. Validate the merged state on creation and update, including maximum HP bonuses. Test lowering the maximum and removing a bonus while at full health.

## Medium priority

3. **Valid zero stats become defaults.** Enter speed 0 or AC 0 in the DM manual player form and save. `web-dm/src/drawers/drawers/PlayerDrawer.tsx` lines 149–151 and 170 replace them with 30 and 10 on create and edit. Both are valid zeros in `server/src/routes/players.ts` lines 35–36. Distinguish blank or invalid input from zero and verify after reload.

4. **An unresolved item spell can stay on Loading indefinitely.** Reference an absent spell ID without a level. `server/src/routes/compendium/spells.ts` returns a null match. `CharacterItemSpellsPanel.tsx` lines 99–130 skip that result, and line 216 continues to display Loading. A rejected request only updates a ref and prevents retries. Track missing and failed lookups in render state, with retry for transient failures. Test a mixed batch too.

5. **Item spells omit the saving throw ability.** Staff Fireball returns check=dex from `server/src/routes/compendium/spells.ts` lines 466–469. `CharacterItemSpellsPanel.tsx` line 289 reads save, which the endpoint never sends, and displays SAVE. Use the check field as the regular spell row does. Test a Dexterity save and an attack in the same item.

## Low priority

6. **Negative spell attacks get two signs.** With proficiency +2 and a spellcasting modifier of −3, `CharacterSpellsPanel.tsx` line 685 computes −1. `CharacterSpellRow.tsx` line 153 always prefixes a plus sign, producing `+-1`. Use a signed number formatter and cover negative, zero and positive values.

## Browser coverage gap

The character suite observed four 404s each for species r_orc and background bg_soldier. `scripts/checks/character-browser-acceptance.mjs` records paths without query strings and exits on failed assertions only. A likely source is the 5e Metamagic fixture reusing 5.5e character data in `character-browser-fixtures.mts` lines 45–46. Capture the scenario and ruleset with each response before classifying this as a product bug. Fail on unexpected reads after accounting for intentional missing fixtures.
