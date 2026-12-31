import { characterLevelFromClasses } from "@beholden/shared/domain/characterClasses";
import { classProgressionRequirements } from "@beholden/shared/domain/classProgressionRequirements";
import { hpProgressionHistoryProblem } from "@beholden/shared/domain/progressionHp";
import { progressionOwnershipProblem } from "@beholden/shared/domain/progressionOwnership";
import { effectiveMaxHp } from "@beholden/shared/domain/actors";
import type { Express } from "express";
import type { StoredConditionInstance } from "../../server/userData.js";
import type { ServerContext } from "../../server/context.js";
import { requireParam } from "../../lib/routeHelpers.js";
import { parseBody } from "../../lib/validate.js";
import { normalizeCharacterSheetForStorage, rowToCharacterSheet, CHARACTER_SHEET_COLS } from "../../lib/db.js";
import { withAbsoluteImageUrl } from "../../lib/routeImageUrl.js";
import { requireAuth } from "../../middleware/auth.js";
import { toCharacterSheetDto } from "../../lib/apiActors.js";
import { getAssignedPlayers, characterSheetDbColumns, mergeLiveStats, syncAssignedPlayerRows, sheetOwnLiveState } from "../../services/characters.js";
import { rollMissingItemCharges } from "../../lib/itemCharges.js";
import { sameConditions } from "../../lib/schemas.js";
import { resolveConditionTransition, shouldClearTrackedConcentration } from "../../services/combatTransitions.js";
import { sweepDependentConditions, sweepPlayerConcentration } from "../../services/combat.js";
import {
  syncLinkedMortalAgeFromCharacter,
  syncLinkedMortalClassFromCharacter,
  syncLinkedMortalNameFromCharacter,
} from "../../services/binders/linkedCharacterSync.js";
import { preserveForeignClassProficiencies, preserveProficienciesOnLevelUp } from "../../lib/levelUpProficiencies.js";
import { CharacterUpdateBody, inventoryRevOf, spellStateRevOf, accountNameFor, identityRequirementError } from "./helpers.js";
import { characterProgressionEligibilityProblem } from "../../services/characterProgressionEligibility.js";
import { characterBuildAuthoredSignature, characterBuildDefinitionProblem, resolveCharacterBuildWrite } from "../../services/characterBuildService.js";
import { BUILD_VIEW_FIELDS, stripCharacterBuildViews } from "@beholden/shared/domain/characterBuild";
import { readSheetCreatures } from "../../lib/sheetCreatures.js";
import { pushCreaturesToCombat } from "../../services/creatureCombatants.js";
import { inventoryValidationProblem } from "../../services/inventoryValidation.js";
import { spellStateValidationProblem } from "../../services/spellStateValidation.js";
import { foldLegacyPreparedSpells } from "@beholden/shared/domain/spellPreparation";
import { foldLegacyHitDice } from "@beholden/shared/domain/hitDice";
import { hitDieMaximaFor } from "../../services/hitDieMaxima.js";
import { mergeLiveJson, takeSheetColumnKeys } from "../../lib/sheetLiveColumns.js";
import { atomic } from "../../server/atomicRoute.js";

/** Saving a character: checks it was not changed elsewhere, validates it, then updates everything that mirrors it. */
export function registerCharacterUpdateRoute(app: Express, ctx: ServerContext) {
  const { db } = ctx;
  const { now } = ctx.helpers;

  // MARK: - PUT /api/me/characters/:id
  app.put("/api/me/characters/:id", requireAuth, atomic(db, (req, res) => {
    const charId = requireParam(req, res, "id");
    if (!charId) return;
    const userId = req.user!.userId;
    const ownerName = accountNameFor(db, userId);
    const existing = db
      .prepare(`SELECT ${CHARACTER_SHEET_COLS} FROM user_characters WHERE id = ? AND user_id = ?`)
      .get(charId, userId) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ ok: false, message: "Not found" });

    const p = parseBody(CharacterUpdateBody, req);
    const ex = rowToCharacterSheet(existing);
    const previousConditions = sheetOwnLiveState(ex).conditions;
    if (p.liveState && (p.liveState.overrides || p.hpCurrent !== undefined || p.liveState.resetDeathSaves) && p.expectedCharacterRevision === undefined) {
      return res.status(428).json({ ok: false, code: "character-revision-required", message: "Reload this character before changing its live stats." });
    }
    if (p.liveState && !sameConditions(previousConditions, p.liveState.previousConditions)) {
      return res.status(409).json({ ok: false, code: "conditions-conflict", message: "Conditions changed elsewhere. Reload and try again." });
    }
    const liveConditions = p.liveState
      ? resolveConditionTransition({ hpCurrent: p.hpCurrent ?? ex.hpCurrent, conditions: p.liveState.conditions as StoredConditionInstance[], stampMissingConcentration: true })
      : undefined;
    const authoredClasses = (p.characterData?.characterBuildCommand as any)?.edits?.classes
      ?? p.characterData?.classes ?? (p.characterData?.characterBuild as any)?.classes;
    const authoredProblems = classProgressionRequirements(authoredClasses, p.level);
    if (authoredProblems.length) return res.status(400).json({ ok: false, code: "invalid-progression", message: authoredProblems[0]!.message, requirements: authoredProblems });
    // Derived mirrors are caches, not authored edits. Updating them must not invalidate
    // the revision held by the sheet that just calculated these values.
    const derivedOnly = Object.keys(p).some((key) => ["syncedAc", "syncedHpMax", "syncedSpeed"].includes(key))
      && Object.keys(p).every((key) => ["syncedAc", "syncedHpMax", "syncedSpeed", "expectedCharacterRevision"].includes(key));
    const t = derivedOnly ? Number(ex.updatedAt) : now();

    if (p.progressionClassEntryId && p.expectedCharacterRevision === undefined) {
      return res.status(428).json({
        ok: false,
        code: "character-revision-required",
        message: "Reload this character before changing its progression.",
      });
    }
    if (p.expectedCharacterRevision !== undefined && Number(ex.updatedAt) !== p.expectedCharacterRevision) {
      return res.status(409).json({
        ok: false,
        code: "stale-character",
        message: "The saved character has changed, possibly because a previous save succeeded without a reply. Reload and review it before saving again.",
        currentRevision: ex.updatedAt,
      });
    }

    // Inventory is replaced as a whole, so every inventory writer must prove
    // which stored version it edited. Without this requirement an older client
    // can silently erase a stash transfer, charge spend, or DM treasure award.
    const touchesInventory = Boolean(
      p.characterData
      && (Object.prototype.hasOwnProperty.call(p.characterData, "inventory")
        || Object.prototype.hasOwnProperty.call(p.characterData, "inventoryContainers")),
    );
    if (touchesInventory && p.expectedInventoryRev === undefined) {
      return res.status(428).json({
        ok: false,
        code: "inventory-revision-required",
        message: "Reload this character before changing its inventory.",
      });
    }
    if (touchesInventory && inventoryRevOf(ex.characterData) !== p.expectedInventoryRev) {
      return res.status(409).json({
        ok: false,
        code: "stale-inventory",
        message: "Your inventory changed on another device and has been reloaded — please redo that change.",
      });
    }
    // "preparedSpells" no longer exists (preparation is a flag on the spell entries), but an older
    // tab may still send it, and that write must pass the same stale-tab check.
    const spellStateFields = new Set(["usedSpellSlots", "preparedSpells", "classSpellSelections", "proficiencies", "concentrationSpell"]);
    const touchesSpellState = Boolean(p.characterData && Object.keys(p.characterData).some((key) => spellStateFields.has(key)));
    const carriesProgression = p.level !== undefined || Boolean(p.characterData && Object.prototype.hasOwnProperty.call(p.characterData, "classes"));
    if (touchesSpellState && !carriesProgression && p.expectedSpellStateRev === undefined && p.expectedCharacterRevision === undefined) {
      return res.status(428).json({ ok: false, code: "spell-state-revision-required", message: "Reload this character before changing spells or spell slots." });
    }
    if (touchesSpellState && p.expectedSpellStateRev !== undefined && spellStateRevOf(ex.characterData) !== p.expectedSpellStateRev) {
      return res.status(409).json({ ok: false, code: "stale-spell-state", message: "Spell state changed on another device. The latest character must be reloaded before retrying." });
    }

    let patchedCharacterData =
      p.characterData !== undefined
        ? (p.characterData === null ? null : { ...(ex.characterData ?? {}), ...p.characterData })
        : ex.characterData;
    if (patchedCharacterData?.characterBuild) {
      if (p.characterData && !p.characterData.characterBuild && Object.keys(p.characterData).some((key) => BUILD_VIEW_FIELDS.has(key))) {
        patchedCharacterData = { ...patchedCharacterData, characterBuildCommand: { type: "edit-view", edits: Object.fromEntries(Object.entries(p.characterData).filter(([key]) => BUILD_VIEW_FIELDS.has(key))) } };
      }
      try { patchedCharacterData = resolveCharacterBuildWrite(db, patchedCharacterData, ex.ruleset); }
      catch (error) { return res.status(400).json({ ok: false, code: "invalid-character-build", message: (error as Error).message }); }
      const authored = characterBuildAuthoredSignature(patchedCharacterData.characterBuild) !== characterBuildAuthoredSignature(ex.characterData?.characterBuild);
      if (authored && p.expectedCharacterRevision === undefined) return res.status(428).json({ ok: false, code: "character-revision-required", message: "Reload this character before changing its build." });
      if (spellStateRevOf(patchedCharacterData) !== spellStateRevOf(ex.characterData) && p.expectedCharacterRevision === undefined && p.expectedSpellStateRev === undefined)
        return res.status(428).json({ ok: false, code: "spell-state-revision-required", message: "Reload this character before changing its spells." });
      if (p.expectedSpellStateRev !== undefined && p.expectedSpellStateRev !== spellStateRevOf(ex.characterData))
        return res.status(409).json({ ok: false, code: "stale-spell-state", message: "Spell state changed on another device. Reload before retrying." });
    } else if (p.level !== undefined || p.characterData && Object.keys(p.characterData).some((key) => BUILD_VIEW_FIELDS.has(key))) {
      return res.status(409).json({ ok: false, code: "character-rebuild-required", message: "Rebuild this beta character's choices before changing its build." });
    }
    // Prepared spells live on the spell entries. A client still sending the old name lists (an
    // older tab) has them folded onto the entries here, so the lists are never stored again.
    const withPreparedFlags = patchedCharacterData
      ? foldLegacyPreparedSpells(patchedCharacterData) ?? patchedCharacterData
      : patchedCharacterData;
    // Hit dice are stored as spent (shared/domain/hitDice); an older tab's "left" counts are
    // converted the same way the migration does.
    const withHitDice = withPreparedFlags
      ? foldLegacyHitDice(withPreparedFlags, hitDieMaximaFor(db, withPreparedFlags, ex.ruleset)) ?? withPreparedFlags
      : withPreparedFlags;
    // Live state and app-worked stats have their own columns (lib/sheetLiveColumns.ts); an older
    // tab or the creator still sending them in the data has them taken out and put there.
    const columnKeys = withHitDice ? takeSheetColumnKeys(withHitDice) : null;
    let requestedCharacterData = columnKeys ? columnKeys.data : withHitDice;
    const appDerivedHpMax = p.syncedHpMax ?? columnKeys?.values.derivedHpMax;
    const appDerivedAc = p.syncedAc ?? columnKeys?.values.derivedAc ?? undefined;
    const appDerivedSpeed = p.syncedSpeed ?? columnKeys?.values.derivedSpeed;
    if (touchesInventory) rollMissingItemCharges(db, requestedCharacterData?.inventory, ex.ruleset);
    const inventoryError = inventoryValidationProblem(requestedCharacterData);
    if (inventoryError) return res.status(400).json({ ok: false, ...inventoryError });
    const spellStateError = spellStateValidationProblem(requestedCharacterData);
    if (spellStateError) return res.status(400).json({ ok: false, ...spellStateError });
    const touchesProgression = p.level !== undefined || (p.characterData != null
      && ["characterBuild", "characterBuildCommand", "classes", "chosenLevelUpFeats", "chosenFeatOptions", "chosenClassFeatIds", "chosenRaceFeatId", "chosenBgOriginFeatId"]
        .some((key) => Object.prototype.hasOwnProperty.call(p.characterData, key)));
    if (touchesProgression) {
      const progressionProblems = classProgressionRequirements(requestedCharacterData?.classes, p.level);
      if (progressionProblems.length) return res.status(400).json({ ok: false, code: "invalid-progression", message: progressionProblems[0]!.message, requirements: progressionProblems });
      if (requestedCharacterData) requestedCharacterData = resolveCharacterBuildWrite(db, requestedCharacterData, ex.ruleset);
      const ownershipError = progressionOwnershipProblem(requestedCharacterData);
      if (ownershipError) return res.status(400).json({ ok: false, code: "invalid-progression-ownership", message: ownershipError });
    }
    // A Binder-linked sheet may have an intentionally cleared age. Require a valid age when the sheet edits it.
    const changesAge = p.characterData != null && Object.hasOwn(p.characterData, "age");
    const identityError = identityRequirementError(requestedCharacterData, changesAge);
    if (identityError) return res.status(400).json({ ok: false, message: identityError });
    const levelSafeCharacterData = requestedCharacterData?.characterBuild ? requestedCharacterData : preserveProficienciesOnLevelUp(
      ex.characterData,
      requestedCharacterData,
      (Array.isArray(requestedCharacterData?.classes) && requestedCharacterData.classes.length > 0
        ? characterLevelFromClasses(requestedCharacterData.classes)
        : p.level ?? ex.level) > ex.level,
    );
    const mergedCharacterData = levelSafeCharacterData?.characterBuild ? levelSafeCharacterData : preserveForeignClassProficiencies(
      ex.characterData,
      levelSafeCharacterData,
      p.progressionClassEntryId,
    );
    const healedFromZero = p.hpCurrent !== undefined && Number(ex.hpCurrent) <= 0 && Number(p.hpCurrent) > 0;
    const nextSheet = {
      name: p.name ?? ex.name,
      playerName: ownerName,
      ruleset: ex.ruleset,
      className: p.className ?? ex.className,
      species: p.species ?? ex.species,
      level: p.level ?? ex.level,
      hpMax: p.hpMax ?? ex.hpMax,
      hpCurrent: p.hpCurrent ?? ex.hpCurrent,
      ac: appDerivedAc ?? p.ac ?? ex.ac,
      speed: p.speed ?? ex.speed,
      strScore: p.strScore !== undefined ? p.strScore : ex.strScore,
      dexScore: p.dexScore !== undefined ? p.dexScore : ex.dexScore,
      conScore: p.conScore !== undefined ? p.conScore : ex.conScore,
      intScore: p.intScore !== undefined ? p.intScore : ex.intScore,
      wisScore: p.wisScore !== undefined ? p.wisScore : ex.wisScore,
      chaScore: p.chaScore !== undefined ? p.chaScore : ex.chaScore,
      color: p.color !== undefined ? p.color : ex.color,
      ...(healedFromZero || p.liveState?.resetDeathSaves
        ? { deathSaves: { success: 0, fail: 0 } }
        : ex.deathSaves ? { deathSaves: ex.deathSaves } : {}),
    };
    const normalized = normalizeCharacterSheetForStorage(nextSheet, mergedCharacterData);
    const touchesHpProgression = p.hpMax !== undefined || p.level !== undefined
      || (p.characterData != null && Object.prototype.hasOwnProperty.call(p.characterData, "hpProgressionHistory"));
    if (touchesHpProgression) {
      const hpHistoryError = hpProgressionHistoryProblem(normalized.characterData, normalized.sheet.level, normalized.sheet.hpMax);
      if (hpHistoryError) return res.status(400).json({ ok: false, code: "invalid-hp-progression", message: hpHistoryError });
    }
    let characterDataForStorage = normalized.characterData;
    if ((Number(normalized.sheet.hpCurrent) <= 0 || (liveConditions && shouldClearTrackedConcentration(liveConditions))) && characterDataForStorage?.concentrationSpell) {
      characterDataForStorage = { ...characterDataForStorage, concentrationSpell: null };
    }
    if (characterDataForStorage) characterDataForStorage = resolveCharacterBuildWrite(db, characterDataForStorage, ex.ruleset);
    const finalNormalized = normalizeCharacterSheetForStorage(
      normalized.sheet,
      characterDataForStorage,
    );
    if (touchesProgression) {
      if (finalNormalized.characterData?.characterBuild) {
        const problem = characterBuildDefinitionProblem(db, finalNormalized.characterData, ex.ruleset);
        if (problem) return res.status(400).json({ ok: false, code: "invalid-character-build", message: problem });
      }
      if (Object.keys(finalNormalized.characterData?.classFeatChoiceConflicts ?? {}).length || Object.keys(finalNormalized.characterData?.classOptionChoiceConflicts ?? {}).length) return res.status(400).json({ ok: false, code: "class-feat-choice-conflict", message: "Conflicting class choices must be resolved in the character editor." });
      const eligibilityError = characterProgressionEligibilityProblem(db, {
        ruleset: ex.ruleset,
        level: finalNormalized.sheet.level,
        scores: {
          str: finalNormalized.sheet.strScore, dex: finalNormalized.sheet.dexScore,
          con: finalNormalized.sheet.conScore, int: finalNormalized.sheet.intScore,
          wis: finalNormalized.sheet.wisScore, cha: finalNormalized.sheet.chaScore,
        },
        characterData: finalNormalized.characterData,
        previousCharacterData: ex.characterData,
      });
      if (eligibilityError) return res.status(400).json({ ok: false, code: "invalid-progression-eligibility", message: eligibilityError });
    }
    const sheetCols = characterSheetDbColumns(finalNormalized.sheet);

    // The HP maximum and speed the player's app worked out, and any live state an older tab sent in
    // the data, go to their columns; unchanged when this save did not carry them.
    const stored = db.prepare("SELECT live_json, derived_hp_max FROM user_characters WHERE id = ?").get(charId) as { live_json: string | null; derived_hp_max: number | null };
    const existingLive = stored.live_json;
    const nextLiveJson = liveConditions && p.liveState
      ? mergeLiveJson(existingLive, { conditions: liveConditions, ...(p.liveState.overrides ? { overrides: { abilityScores: {}, permanent: {}, ...p.liveState.overrides } } : {}) })
      : columnKeys?.values.live ? mergeLiveJson(existingLive, columnKeys.values.live) : (existingLive ?? "{}");
    // Current hit points stop at the maximum. A save that changes what the maximum is built from
    // (a level, a feat, an item) is left alone: the app sends the new maximum straight afterwards.
    const maxIsKnown = appDerivedHpMax != null || (p.characterData === undefined && p.hpMax === undefined && p.level === undefined);
    const hpMaxNow = appDerivedHpMax ?? stored.derived_hp_max ?? sheetCols.hpMax;
    if (maxIsKnown && hpMaxNow > 0) {
      const overrides = (JSON.parse(nextLiveJson) as { overrides?: { hpMaxBonus?: number } }).overrides;
      sheetCols.hpCurrent = Math.min(sheetCols.hpCurrent, effectiveMaxHp(hpMaxNow, overrides));
    }
    db.prepare(`
      UPDATE user_characters SET
        name=?, player_name=?, class_name=?, species=?, level=?, hp_max=?, hp_current=?, ac=?, speed=?,
        str_score=?, dex_score=?, con_score=?, int_score=?, wis_score=?, cha_score=?, color=?,
        death_saves_success=?, death_saves_fail=?, character_data_json=?,
        derived_hp_max = CASE WHEN ? THEN ? ELSE derived_hp_max END,
        derived_speed = CASE WHEN ? THEN ? ELSE derived_speed END,
        live_json=?, updated_at=?
      WHERE id=? AND user_id=?
    `).run(
      sheetCols.name, sheetCols.playerName, sheetCols.className, sheetCols.species, sheetCols.level, sheetCols.hpMax, sheetCols.hpCurrent,
      sheetCols.ac, sheetCols.speed, sheetCols.strScore, sheetCols.dexScore, sheetCols.conScore, sheetCols.intScore, sheetCols.wisScore,
      sheetCols.chaScore, sheetCols.color, sheetCols.deathSavesSuccess, sheetCols.deathSavesFail,
      characterDataForStorage ? JSON.stringify(stripCharacterBuildViews(characterDataForStorage)) : null,
      appDerivedHpMax !== undefined ? 1 : 0, appDerivedHpMax ?? null,
      appDerivedSpeed !== undefined ? 1 : 0, appDerivedSpeed ?? null,
      nextLiveJson,
      t, charId, userId
    );
    if (p.characterData
      && Array.isArray(p.characterData.progressionRepairIssues)
      && p.characterData.progressionRepairIssues.length === 0
      && p.characterData.progressionRepairBaseline
      && typeof p.characterData.progressionRepairBaseline === "object"
      && (p.characterData.progressionRepairBaseline as Record<string, unknown>).resetReason === "ambiguous-beta-progression") {
      db.prepare("DELETE FROM character_progression_migration_report WHERE character_id = ?").run(charId);
    }
    if (p.characterData !== undefined && Object.prototype.hasOwnProperty.call(p.characterData ?? {}, "age")) {
      syncLinkedMortalAgeFromCharacter(db, charId, characterDataForStorage, t);
    }
    if (p.name !== undefined) {
      syncLinkedMortalNameFromCharacter(db, charId, sheetCols.name, ctx.helpers.normalizeKey(sheetCols.name), t);
    }
    syncLinkedMortalClassFromCharacter(db, charId, finalNormalized.sheet.className, t);

    if (liveConditions) {
      for (const { player_id } of getAssignedPlayers(db, charId)) {
        sweepPlayerConcentration(db, ctx.broadcast, player_id, previousConditions, liveConditions, t);
      }
    }
    const endedConcentrations = syncAssignedPlayerRows(
      db,
      ctx.broadcast,
      charId,
      p.hpCurrent !== undefined ? { previousHp: Number(ex.hpCurrent), hpCurrent: Number(finalNormalized.sheet.hpCurrent) } : undefined,
    );
    for (const { encounterId, ended } of endedConcentrations) {
      sweepDependentConditions(db, ctx.broadcast, encounterId, ended, t, ended.casterId);
    }

    if (p.characterData && Object.hasOwn(p.characterData, "creatures")) {
      pushCreaturesToCombat(db, ctx.broadcast, charId, readSheetCreatures(ex.characterData?.creatures), readSheetCreatures(characterDataForStorage?.creatures), t);
    }

    const updated = db.prepare(`SELECT ${CHARACTER_SHEET_COLS} FROM user_characters WHERE id = ?`).get(charId) as Record<string, unknown>;
    const updatedSheet = rowToCharacterSheet(updated);
    const liveResponse = p.liveState ? mergeLiveStats(db, updatedSheet, []) : updatedSheet;
    res.json({
      ...withAbsoluteImageUrl(req, toCharacterSheetDto({ ...liveResponse, ac: updatedSheet.ac, campaigns: [] })),
      inventoryRev: inventoryRevOf(updatedSheet.characterData),
      spellStateRev: spellStateRevOf(updatedSheet.characterData),
    });
  }));
}
