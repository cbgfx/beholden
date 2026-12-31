# Code audit: Beholden, its tests and the Compendium files

31 December 2026. Beholden revision `b87344f`, Compendium revision `38c0af6`. Nothing was changed by the audit.

"Confirmed" means the fault was reproduced by running the real code or data. "By reading" means it follows from the code but was not reproduced.

**Later the same day:** all ten findings were fixed, together with those of the second audit (`Beholden-Compendium-Audit.md`). The text below describes the state before that.

One finding was settled differently: no 5e monster was deleted (8). Each now names its book, which tells the versions apart.

The third audit (`beholden-compendium-code-audit.md`) was then worked through as well. Not changed, because the claim did not hold:

- Orphaned images: already removed when the server starts.
- Experience awarded twice after a fight is reset: resetting is meant to allow that.
- Editing a campaign from the Binder: the list only shows campaigns the user runs, which is what saving checks.

The Spellthief bow now works like a longbow (range 150/600). Ship cannons have no range on purpose.

## Overview

| # | Where | Finding | Priority | Status |
|---|---|---|---|---|
| 1 | Compendium and Beholden data | Higher slots never raise damage or healing for 71 spells | High | Confirmed |
| 2 | Compendium | No 5e spell shows its save or attack | High | Confirmed |
| 3 | Beholden or Compendium | 5e healing spells show no healing | High | Confirmed |
| 4 | Tests | The fault-injection script stops at fault 16 of 38 and leaves a report that looks clean | High | Confirmed |
| 5 | Tests | 12 of 33 new planted faults went unnoticed by the unit tests | High | Confirmed |
| 6 | Beholden | Two devices editing one note: the last save wins silently | Medium | By reading |
| 7 | Compendium | Individual broken spells and monsters | Medium | Confirmed |
| 8 | Compendium | 246 5e monsters appear twice and cannot be told apart | Medium | Confirmed |
| 9 | Compendium | No README, check or test; import order matters | Medium | Confirmed |
| 10 | Both | Small maintenance items | Low | Confirmed |

## High priority

### 1. Higher slots do not raise damage or healing

With `WotC_2024_only.json` imported, Fireball cast with a 7th-level slot shows 8d6; it should be 12d6. The same happens for 71 leveled spells whose text says the dice grow, including Cure Wounds, Healing Word, Burning Hands and Spirit Guardians. They have only a base roll in `rolls`.

- The built-in rules file, `shared/src/srd/default_compendium_5.5e.json`, has the same gap for 48 spells. Fireball and Lightning Bolt were repaired there after the last audit.
- Importing the 2024 file overwrites those two repaired spells, so the Staff of the Magi goes back to 8d6 instead of 12d6.
- The app is right: `getScaledSpellDamage` in `web-player/src/views/character/spells/CharacterSpellShared.ts:68` picks the correct row when it exists, as the 5e file shows.

**Fix:** add one roll per slot level to both files, generated once from the "Using a Higher-Level Spell Slot" text and then checked by hand. Spells that add targets, darts or beams rather than dice stay as they are.

**Test:** for every spell in the built-in file whose higher-level text adds dice, require more than one roll level.

### 2. No 5e spell shows its save or attack

None of the 510 spells in `WotC_5e_Combined.json` has a `check` value, nor any of the 128 in `5e_spells_to_5.5e.json`. The sheet uses only that value (`CharacterSpellRow.tsx:10-15`), so the HIT / DC column is empty for 5e casters. The text names a saving throw in 207 spells and a spell attack in 34 of the 5e file, and in 66 and 8 of the converted file.

The invocation rules read the same value to recognise an attack cantrip (`server/src/services/characterProgressionEligibility.ts:224`, `LevelUpUtils.ts:204`). Few cantrips in these files are affected today, so this is a side effect rather than a second fault.

**Fix:** fill in `check` in both files from the text (`attack`, `str` … `cha`). Review spells with both an attack and a save by hand.

### 3. 5e healing spells show no healing

Cure Wounds, Healing Word, Mass Cure Wounds, Mass Healing Word, Prayer of Healing, Healing Spirit and Regenerate show nothing in the EFFECT column. Their rolls are described as "Heal" but have no `effect`, and the app recognises only damage words (`CharacterSpellShared.ts:76`).

**Fix:** put `"effect": "healing"` on those rolls, in the converted file's Healing Spirit too.

### 4. The fault-injection script stops halfway

`npm run audit:tests` plants known faults to prove the tests catch them. Fault 16, `portrait-import-retry`, looks for `pendingImports.current.get(text) ??`, but `PlayerHomeView.tsx:96` now says `get(cleanText)`. The script stops there, so the last 23 faults, including all 17 for the DM app, no longer run.

It still writes its report first (`audit-test-effectiveness.mjs:207`), holding only the 15 that passed. That happened at 09:24 today: `docs/testing/test-effectiveness-results.json` now has 15 entries where the committed one has 26. **Do not commit that file**; restore it.

**Fix:**
- Update the text at line 52.
- Check every search text before starting, and list all that no longer match.
- Record in the report whether the run was complete.
- Include `shared` in the inventory (line 134). Its 44 test files are not looked at.
- Run it in CI, weekly if it is too slow for every push. No workflow runs it now.

### 5. Faults the unit tests do not notice

I planted 33 new faults in separate copies, one at a time, and ran the full unit suite of that app each time. 21 were caught. These 12 were not. The code is correct today, but nothing would warn you if it broke.

| Fault planted | Guarding code |
|---|---|
| A player can change another player's hit points | `server/src/routes/characters/fieldPatchRoutes.ts:162` |
| A player can change another player's inspiration | same file, line 305 |
| A character can join a campaign its owner is not in | `characters/campaignRoutes.ts:43` |
| Anyone who can read a Binder can delete it | `binders/core.ts:507` |
| A player can edit a Compendium spell | `compendium/spells.ts:540` |
| A player can delete a Compendium item | `compendium/items.ts:596` |
| A player can delete a Compendium monster | `compendium/monsters.ts:306` |
| Legendary actions do not return at the start of a turn | `combat/core.ts:185` |
| The spell drawer ignores the caster's highest slot | `CharacterSpellsPanel.tsx:711` |
| Save DC on item spells is one too low | `CharacterItemSpellsPanel.tsx:130` |
| Plot Board deletes a column and its notes even after Cancel | `PlotBoardView.tsx:161` |
| Plot Board "Hide done" hides the unfinished cards | `PlotBoardView.tsx:166` |

**Fix:** write one table-driven server test that calls every changing route as a stranger, a player and a DM and checks who is refused. It covers the first seven rows and every route added later. The other five need one small test each.

## Medium priority

### 6. Two devices editing one note

`PUT /api/notes/:noteId` (`server/src/routes/notes.ts:183`) saves whatever text arrives, without checking which version it was based on. Ticking a checkbox also sends the whole note (`useNoteChecklist.ts:30`). If one device has a note open while another changes it, the later save removes the earlier one without a message. Characters, the stash and conditions already guard against this.

**Fix:** send the note's `updatedAt` with the text and answer 409 when it is outdated. For a tick, reload the note and tick again.

### 7. Broken entries

| Entry | File and line | Problem |
|---|---|---|
| Homunculus Servant (spell) | `WotC_2024_only.json:120270` | The description is literally `[object Object]`. It is stored as a cantrip although it is a ritual with a 100 GP component; check the level against the book |
| Wall of Ice, Weird | `WotC_2024_only.json:126694`, `126960` | No roll, though the text has damage. Weird is also missing in the built-in file |
| Enervation | `WotC_5e_Combined.json:440116` | Shows 5d8 at 5th level; the text says 4d8. The 5th-level roll is missing |
| Holy Weapon, Immolation, Infestation, Investiture of Flame, Jim's Magic Missile, Mental Prison | 5e and converted files | No damage roll. Infestation also lacks its growth at levels 5, 11 and 17 |
| Antagonize, Mind Spike, Spray of Cards, Storm Sphere | 5e file; all but Mind Spike in the converted file | Only one roll although the damage grows |
| Encode Thoughts | `WotC_5e_Combined.json:440037`, converted file | On no spell list, so no class can pick it |
| Dunbarrow Witch, Specter of Night | `WotC_5e_Combined.json:142925`, `333161` | Leftover import codes such as `{@recharge}` in the text |
| Enemies Abound | 5e file | Stored twice (`s_enemies_abound`, `s_enemies_abound_5e`). Before removing one, check whether a character uses its ID |

### 8. Duplicate 5e monsters

246 monster names occur twice, for example `m_alhoon` and `m_alhoon_2`. None are exact copies, so they are probably two printings. In 104 pairs neither has a source, and in 130 only one does, so the list cannot show which is which.

More widely, `source` is missing on 558 5e monsters and 1,468 5e items, and on 51 monsters and 56 items for 2024.

**Fix:** fill in the source for the 246 pairs first. Delete a version only after deciding that you do not want it: saved encounters may refer to its ID.

### 9. The Compendium has no safety net

- `5e_spells_to_5.5e.json` and `TA - Monsters.json` are refused unless the WotC files were imported first. Nothing says so.
- `TA - Feats.json` holds 2 feats that are identical to ones in `WotC_2024_only.json`.
- Nothing checks the files before they are committed. Findings 1, 2, 3 and 7 could all have been caught automatically.

**Fix:** add a README with the import order, and one check script that validates each file against Beholden's schema and looks for `[object Object]`, `{@`, missing sources, dice in the text without a roll, and saves without `check`.

## Low priority

### 10. Maintenance

- **CI uses an older npm than the project asks for:** 12.2.0 in `ci.yml:26` and `release.yml:26`, against `>=12.2.3` in `package.json`.
- **Two moderate `npm audit` warnings**, both from `minimatch`. It is used only by the lint tools; the app you run has none. `npm audit fix` resolves them.
- **`web-dm/src/views/BinderView/useValidMentionIds.ts:7`** contains an invisible NUL character, so Git treats the file as binary and shows no differences. Write it as `"\0"`.

## State of the tests

| Check | Result |
|---|---|
| Types and lint | Clean |
| Unit tests | All 2,328 pass (server 984, web-player 835, web-dm 269, shared 240) |
| Production build, build paths, size budgets, start-up check | Pass |
| Browser suites | Pass: 20 character scenarios, 9 DM scenarios, no page errors |

**Good:** no skipped tests, no tests without a check, and no snapshots that get approved unread. The server tests use a real database and run 91% of its lines. Private notes, live updates, login and admin rules are well guarded.

**Weak spots:**
- **DM app:** 76 files (10,805 of 34,292 lines) are never loaded by a unit test. They include `CombatView.tsx`, the monster and spell forms, `TreasureDrawer.tsx`, `PolymorphDrawer.tsx` and `PlotBoardView.tsx`. The browser suite covers part of combat.
- **Player app:** 40 files (6,661 of 47,868 lines), mainly the sheet layout, recovery and defenses panels, and the party and bastion pages.
- **Server:** the least-run files are `compendium/items.ts` (182 of 607 lines not run), `binders/lore.ts` (162 of 402) and `binders/core.ts` (127 of 582).

## Findings of 29 December

| Finding | Now |
|---|---|
| Staff of the Magi damage | Fixed with the built-in rules; returns after importing the 2024 file (finding 1) |
| Hit points above the maximum | Fixed |
| Zero AC or speed replaced by defaults | Fixed |
| Item spell stuck on Loading | Fixed, with a Retry button |
| Item spell without its save | Fixed |
| `+-1` attack bonus | Fixed |
| Unexplained 404s in the browser suite | Gone; failed reads are now recorded |

## Suggested order

1. Restore the test report and repair the fault-injection script (4).
2. Write the who-may-do-what test (5).
3. Write the Compendium check script (9), then use it while repairing the data (1, 2, 3, 7).
4. Add version checks to notes (6).
5. Sort out the duplicate monsters (8) and the small items (10).

## Not covered

- Rules text was not compared with the books; only text against numbers within each file.
- Read closely: login and access, admin, live updates, combat, character saving, notes and Plot Board, stash, imports. Not read line by line: treasure, adventure import, most of the bastion code, the character creator and level-up, and most screens. For those the audit relies on the tests.
- Phones, slow networks and large real-life databases were not tried.
