import { classProgressionRequirements } from "@beholden/shared/domain/classProgressionRequirements";
import { hpProgressionHistoryProblem } from "@beholden/shared/domain/progressionHp";
import { effectiveMaxHp } from "@beholden/shared/domain/actors";
import type { Express } from "express";
import type { ServerContext } from "../../server/context.js";
import { parseBody } from "../../lib/validate.js";
import { normalizeCharacterSheetForStorage, rowToCharacterSheet, CHARACTER_SHEET_COLS } from "../../lib/db.js";
import { requireAuth } from "../../middleware/auth.js";
import { toCharacterCampaignAssignmentDto, toCharacterSheetDto } from "../../lib/apiActors.js";
import { getAssignments, assignmentsToJson, characterSheetDbColumns, syncAssignedPlayerRows } from "../../services/characters.js";
import { rollMissingItemCharges } from "../../lib/itemCharges.js";
import { withAbsoluteImageUrl } from "../../lib/routeImageUrl.js";
import {
  syncLinkedMortalAgeFromCharacter,
  syncLinkedMortalClassFromCharacter,
  syncLinkedMortalNameFromCharacter,
} from "../../services/binders/linkedCharacterSync.js";
import { CharacterCreateBody, toCharacterSheetDtoInput, accountNameFor, identityRequirementError } from "./helpers.js";
import { characterProgressionEligibilityProblem } from "../../services/characterProgressionEligibility.js";
import { characterBuildDefinitionProblem, createCharacterBuildData, resolveCharacterBuildWrite } from "../../services/characterBuildService.js";
import { stripCharacterBuildViews } from "@beholden/shared/domain/characterBuild";
import { inventoryValidationProblem } from "../../services/inventoryValidation.js";
import { spellStateValidationProblem } from "../../services/spellStateValidation.js";
import { foldLegacyPreparedSpells } from "@beholden/shared/domain/spellPreparation";
import { tagLegacyCoins } from "../../lib/migrations/legacyInventoryFacts.js";
import { mergeLiveJson, takeSheetColumnKeys } from "../../lib/sheetLiveColumns.js";
import { atomic } from "../../server/atomicRoute.js";

/** Creating a character, whether new, imported from a file, or a retry of either. */
export function registerCharacterCreateRoute(app: Express, ctx: ServerContext) {
  const { db } = ctx;
  const { uid, now } = ctx.helpers;

  // MARK: - POST /api/me/characters
  app.post("/api/me/characters", requireAuth, atomic(db, (req, res) => {
    const userId = req.user!.userId;
    const ownerName = accountNameFor(db, userId);
    const p = parseBody(CharacterCreateBody, req);
    if (p.restoreFromExport && !p.characterData?.characterBuild) return res.status(409).json({ ok: false, code: "character-rebuild-required", message: "This beta export needs conversion or rebuilding before it can be imported." });
    // The same token means the creator is retrying: an earlier attempt was saved, but its reply may
    // have been lost. The retry updates that character rather than making a second one, so edits
    // made in between are kept - unless it has been used since, when overwriting it would lose play.
    const prior = p.creationToken
      ? db.prepare("SELECT id, name, created_at, updated_at FROM user_characters WHERE user_id = ? AND creation_token = ?")
        .get(userId, p.creationToken) as { id: string; name: string; created_at: number; updated_at: number } | undefined
      : undefined;
    if (prior && prior.updated_at !== prior.created_at) {
      return res.status(409).json({
        ok: false,
        code: "creation-token-used",
        characterId: prior.id,
        message: `"${prior.name}" was already created and has changed since, so it was not replaced. Open it from your characters, or choose Create Character again to make a separate one.`,
      });
    }
    const progressionProblems = classProgressionRequirements(p.characterData?.classes, p.level);
    if (progressionProblems.length) return res.status(400).json({ ok: false, code: "invalid-progression", message: progressionProblems[0]!.message, requirements: progressionProblems });
    const identityError = identityRequirementError(p.characterData);
    if (identityError) return res.status(400).json({ ok: false, message: identityError });
    if (p.characterData) {
      try { p.characterData = createCharacterBuildData(db, p.characterData, p.ruleset); }
      catch (error) { return res.status(400).json({ ok: false, code: "invalid-character-build", message: (error as Error).message }); }
      const problems = classProgressionRequirements(p.characterData.classes, p.level);
      if (problems.length) return res.status(400).json({ ok: false, code: "invalid-progression", message: problems[0]!.message, requirements: problems });
    }
    const id = prior?.id ?? uid();
    const t = now();
    // The creator sends its worked-out HP maximum (and possibly AC or speed) in the data: those, and
    // any live state, belong in their columns (lib/sheetLiveColumns.ts), not the blob.
    const incomingData = p.characterData ? (foldLegacyPreparedSpells(p.characterData) ?? p.characterData) : null;
    // A file exported before coins carried a currency code would otherwise show no gold.
    if (p.restoreFromExport && incomingData) tagLegacyCoins(incomingData.inventory);
    const createColumns = incomingData ? takeSheetColumnKeys(incomingData) : null;
    const normalized = normalizeCharacterSheetForStorage({
      name: p.name,
      playerName: ownerName,
      ruleset: p.ruleset,
      className: p.className ?? "",
      species: p.species ?? "",
      level: p.level ?? 1,
      hpMax: p.hpMax ?? 0,
      hpCurrent: p.hpCurrent ?? p.hpMax ?? 0,
      ac: createColumns?.values.derivedAc ?? p.ac ?? 10,
      speed: p.speed ?? 30,
      strScore: p.strScore ?? null,
      dexScore: p.dexScore ?? null,
      conScore: p.conScore ?? null,
      intScore: p.intScore ?? null,
      wisScore: p.wisScore ?? null,
      chaScore: p.chaScore ?? null,
      color: p.color ?? null,
      ...(p.deathSaves ? { deathSaves: p.deathSaves } : {}),
    }, createColumns ? createColumns.data : incomingData);
    if (normalized.characterData) normalized.characterData = resolveCharacterBuildWrite(db, normalized.characterData, p.ruleset);
    if (normalized.characterData?.characterBuild) {
      const problem = characterBuildDefinitionProblem(db, normalized.characterData, p.ruleset);
      if (problem) return res.status(400).json({ ok: false, code: "invalid-character-build", message: problem });
    }
    if (!p.restoreFromExport && (Object.keys(normalized.characterData?.classFeatChoiceConflicts ?? {}).length || Object.keys(normalized.characterData?.classOptionChoiceConflicts ?? {}).length)) return res.status(400).json({ ok: false, code: "class-feat-choice-conflict", message: "Conflicting class choices must be resolved in the character editor." });
    rollMissingItemCharges(db, normalized.characterData?.inventory, p.ruleset);
    const inventoryError = inventoryValidationProblem(normalized.characterData);
    if (inventoryError) return res.status(400).json({ ok: false, ...inventoryError });
    const spellStateError = spellStateValidationProblem(normalized.characterData);
    if (spellStateError) return res.status(400).json({ ok: false, ...spellStateError });
    const hpHistoryError = hpProgressionHistoryProblem(normalized.characterData, normalized.sheet.level, normalized.sheet.hpMax);
    if (hpHistoryError) return res.status(400).json({ ok: false, code: "invalid-hp-progression", message: hpHistoryError });
    const eligibilityError = characterProgressionEligibilityProblem(db, {
      ruleset: p.ruleset ?? "5.5e", level: normalized.sheet.level,
      scores: { str: normalized.sheet.strScore, dex: normalized.sheet.dexScore, con: normalized.sheet.conScore, int: normalized.sheet.intScore, wis: normalized.sheet.wisScore, cha: normalized.sheet.chaScore },
      characterData: p.restoreFromExport && Array.isArray(normalized.characterData?.progressionRepairIssues)
        && normalized.characterData.progressionRepairIssues.length > 0
        ? { ...normalized.characterData, progressionSchemaVersion: 1 }
        : { ...normalized.characterData, progressionSchemaVersion: 3 },
      restoringFromExport: p.restoreFromExport === true,
    });
    if (eligibilityError) return res.status(400).json({ ok: false, code: "invalid-progression-eligibility", message: eligibilityError });
    const sheetCols = characterSheetDbColumns(normalized.sheet);
    const liveJson = mergeLiveJson(
      mergeLiveJson("{}", createColumns?.values.live),
      p.overrides || p.conditions
        ? { ...(p.overrides ? { overrides: p.overrides } : {}), ...(p.conditions ? { conditions: p.conditions } : {}) }
        : undefined,
    );
    // Without a worked-out maximum in the file, the player's app settles this when it first opens the sheet.
    const derivedHpMax = createColumns?.values.derivedHpMax;
    if (derivedHpMax != null) {
      const overrides = (JSON.parse(liveJson) as { overrides?: { hpMaxBonus?: number } }).overrides;
      sheetCols.hpCurrent = Math.min(sheetCols.hpCurrent, effectiveMaxHp(derivedHpMax, overrides));
    }

    db.prepare(`
      INSERT INTO user_characters
          (id, user_id, creation_token, name, player_name, ruleset, class_name, species, level, hp_max, hp_current, ac, speed,
         str_score, dex_score, con_score, int_score, wis_score, cha_score, color, death_saves_success, death_saves_fail,
         image_url, character_data_json, live_json, derived_hp_max, derived_speed, shared_notes, is_active, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name=excluded.name, player_name=excluded.player_name, ruleset=excluded.ruleset, class_name=excluded.class_name,
        species=excluded.species, level=excluded.level, hp_max=excluded.hp_max, hp_current=excluded.hp_current,
        ac=excluded.ac, speed=excluded.speed, str_score=excluded.str_score, dex_score=excluded.dex_score,
        con_score=excluded.con_score, int_score=excluded.int_score, wis_score=excluded.wis_score, cha_score=excluded.cha_score,
        color=excluded.color, death_saves_success=excluded.death_saves_success, death_saves_fail=excluded.death_saves_fail,
        character_data_json=excluded.character_data_json, live_json=excluded.live_json,
        derived_hp_max=excluded.derived_hp_max, derived_speed=excluded.derived_speed,
        shared_notes=excluded.shared_notes, is_active=excluded.is_active,
        created_at=excluded.created_at, updated_at=excluded.updated_at
    `).run(
        id, userId, p.creationToken ?? null, sheetCols.name, sheetCols.playerName, sheetCols.ruleset, sheetCols.className, sheetCols.species, sheetCols.level,
      sheetCols.hpMax, sheetCols.hpCurrent, sheetCols.ac, sheetCols.speed,
      sheetCols.strScore, sheetCols.dexScore, sheetCols.conScore, sheetCols.intScore, sheetCols.wisScore, sheetCols.chaScore,
      sheetCols.color, sheetCols.deathSavesSuccess, sheetCols.deathSavesFail,
      normalized.characterData ? JSON.stringify(stripCharacterBuildViews(normalized.characterData)) : null,
      liveJson,
      derivedHpMax ?? null,
      createColumns?.values.derivedSpeed ?? null,
      p.sharedNotes ?? "",
      p.isActive === false ? 0 : 1,
      t, t,
    );

    const row = db.prepare(`SELECT ${CHARACTER_SHEET_COLS} FROM user_characters WHERE id = ?`).get(id) as Record<string, unknown>;
    const sheet = rowToCharacterSheet(row);
    if (!prior) return res.json(withAbsoluteImageUrl(req, toCharacterSheetDto({ ...sheet, campaigns: [] })));
    // The earlier attempt may already have joined campaigns, so tell them about the new details.
    syncLinkedMortalNameFromCharacter(db, id, sheetCols.name, ctx.helpers.normalizeKey(sheetCols.name), t);
    syncLinkedMortalClassFromCharacter(db, id, sheetCols.className, t);
    syncLinkedMortalAgeFromCharacter(db, id, normalized.characterData, t);
    syncAssignedPlayerRows(db, ctx.broadcast, id);
    res.json(withAbsoluteImageUrl(req, toCharacterSheetDto(
      toCharacterSheetDtoInput(sheet, toCharacterCampaignAssignmentDto(assignmentsToJson(getAssignments(db, id)))),
    )));
  }));
}
