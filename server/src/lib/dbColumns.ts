// server/src/lib/dbColumns.ts
// SQL column constants — single source of truth for SELECT column lists.
// Use as: db.prepare(`SELECT ${COLS} FROM table WHERE ...`)

export const ADVENTURE_COLS =
  "id, campaign_id, name, status, sort, created_at, updated_at";

export const ENCOUNTER_COLS =
  "id, campaign_id, adventure_id, name, status, sort, " +
  "combat_round, combat_active_combatant_id, xp_awarded_at, created_at, updated_at";

export const CAMPAIGN_CHARACTER_STORED_COLS =
  "id, campaign_id, user_id, character_id, player_name, character_name, class_name, species, level, " +
  "hp_max, hp_current, ac, speed, str, dex, con, int, wis, cha, color, synced_ac, " +
  "death_saves_success, death_saves_fail, is_dead, live_json, image_url, image_updated_at, " +
  "shared_notes, created_at, updated_at";

export const CAMPAIGN_CHARACTER_COLS = CAMPAIGN_CHARACTER_STORED_COLS + ", saving_throw_proficiencies_json, creatures_json";

export const CHARACTER_SHEET_COLS =
  "id, user_id, name, player_name, ruleset, class_name, species, level, hp_max, hp_current, ac, speed, " +
  "str_score, dex_score, con_score, int_score, wis_score, cha_score, color, death_saves_success, death_saves_fail, is_dead, " +
  "image_url, image_updated_at, character_data_json, live_json, derived_hp_max, derived_speed, shared_notes, " +
  "is_active, created_at, updated_at";

export const INPC_COLS =
  "id, campaign_id, monster_id, binder_mortal_id, name, label, friendly, " +
  "hp_max, hp_current, hp_details, ac, ac_details, sort, created_at, updated_at";

// Resolve the current portrait only within the campaign's linked Binder.
export const INPC_VIEW_COLS = `${INPC_COLS},
  (SELECT m.image_url || CASE WHEN m.image_updated_at IS NULL THEN '' ELSE '?v=' || m.image_updated_at END
   FROM mortals m
   JOIN binder_records br ON br.id = m.id
   JOIN campaigns c ON c.binder_id = br.binder_id
   WHERE c.id = inpcs.campaign_id AND m.id = inpcs.binder_mortal_id) AS image_url`;

export const NOTE_COLS =
  "id, campaign_id, adventure_id, title, text, done, board_column_id, sort, created_at, updated_at";

export const TREASURE_COLS =
  "id, campaign_id, adventure_id, encounter_id, source, item_id, name, rarity, type, type_key, " +
  "attunement, magic, text, qty, sort, created_at, updated_at";

export const PARTY_INVENTORY_COLS =
  "id, campaign_id, name, quantity, weight, notes, source, item_id, rarity, type, description, " +
  "payload_json, sort, created_at, updated_at";

export const CONDITION_COLS =
  "id, campaign_id, key, name, description, sort, created_at, updated_at";

export const ENCOUNTER_ACTOR_COLS =
  "id, encounter_id, base_type, base_id, snapshot_json, live_json, sort, " +
  "created_at, updated_at";
