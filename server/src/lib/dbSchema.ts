import { PLAYER_ROWS_VIEW_SQL } from "./playerRowsView.js";

export const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS application_metadata (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT,
  image_url TEXT,
  image_updated_at INTEGER,
  shared_notes TEXT NOT NULL DEFAULT '',
  campaign_story TEXT,
  campaign_notes TEXT,
  ruleset TEXT NOT NULL DEFAULT '5.5e' CHECK(ruleset IN ('5e', '5.5e')),
  party_currency_json TEXT NOT NULL DEFAULT '{"PP":0,"GP":0,"SP":0,"CP":0}',
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0, 1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS adventures (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS encounters (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  adventure_id TEXT NOT NULL REFERENCES adventures(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Open',
  sort INTEGER,
  combat_round INTEGER,
  combat_active_combatant_id TEXT,
  -- When the party was paid for this fight. Set once, cleared by reopening the encounter, so the
  -- same victory cannot be awarded twice by a second click.
  xp_awarded_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- One guarded, durable undo record per encounter. Entries contain only fields changed by a combat action.
CREATE TABLE IF NOT EXISTS combat_undo (
  encounter_id TEXT PRIMARY KEY REFERENCES encounters(id) ON DELETE CASCADE,
  version TEXT NOT NULL,
  label TEXT NOT NULL,
  changes_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  character_id TEXT REFERENCES user_characters(id) ON DELETE SET NULL,
  player_name TEXT NOT NULL DEFAULT '',
  character_name TEXT NOT NULL DEFAULT '',
  class_name TEXT NOT NULL DEFAULT '',
  species TEXT NOT NULL DEFAULT '',
  level INTEGER NOT NULL DEFAULT 1,
  hp_max INTEGER NOT NULL DEFAULT 10,
  hp_current INTEGER NOT NULL DEFAULT 10,
  ac INTEGER NOT NULL DEFAULT 10,
  speed INTEGER,
  str INTEGER,
  dex INTEGER,
  con INTEGER,
  int INTEGER,
  wis INTEGER,
  cha INTEGER,
  color TEXT,
  synced_ac INTEGER,
  death_saves_success INTEGER,
  death_saves_fail INTEGER,
  is_dead INTEGER NOT NULL DEFAULT 0 CHECK(is_dead IN (0,1)),
  live_json TEXT NOT NULL,
  image_url TEXT,
  image_updated_at INTEGER,
  shared_notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS inpcs (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  monster_id TEXT,
  binder_mortal_id TEXT,
  name TEXT NOT NULL,
  label TEXT,
  friendly INTEGER NOT NULL DEFAULT 1,
  hp_max INTEGER NOT NULL,
  hp_current INTEGER NOT NULL,
  hp_details TEXT,
  ac INTEGER NOT NULL,
  ac_details TEXT,
  sort INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- The plot board's columns. They belong to the campaign and have nothing to do with adventures.
CREATE TABLE IF NOT EXISTS board_columns (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  -- Hidden columns keep their notes off the campaign page. The board always shows them.
  hidden INTEGER NOT NULL DEFAULT 0 CHECK(hidden IN (0, 1)),
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  adventure_id TEXT,
  title TEXT NOT NULL DEFAULT 'Note',
  text TEXT NOT NULL DEFAULT '',
  -- Marked done on the plot board, which also takes a campaign note off the campaign page.
  done INTEGER NOT NULL DEFAULT 0 CHECK(done IN (0, 1)),
  -- Where a campaign note sits on the plot board. Null is the first column.
  board_column_id TEXT REFERENCES board_columns(id) ON DELETE SET NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (adventure_id) REFERENCES adventures(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS treasure (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  adventure_id TEXT,
  encounter_id TEXT,
  source TEXT NOT NULL DEFAULT 'custom',
  item_id TEXT,
  name TEXT NOT NULL DEFAULT 'New Item',
  rarity TEXT,
  type TEXT,
  type_key TEXT,
  attunement INTEGER NOT NULL DEFAULT 0,
  magic INTEGER NOT NULL DEFAULT 0,
  text TEXT NOT NULL DEFAULT '',
  qty INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (adventure_id) REFERENCES adventures(id) ON DELETE CASCADE,
  FOREIGN KEY (encounter_id) REFERENCES encounters(id) ON DELETE CASCADE
);

CREATE TRIGGER IF NOT EXISTS trg_adventures_campaign_scope_update
BEFORE UPDATE OF campaign_id ON adventures
WHEN EXISTS (SELECT 1 FROM encounters WHERE adventure_id = OLD.id AND campaign_id <> NEW.campaign_id)
  OR EXISTS (SELECT 1 FROM notes WHERE adventure_id = OLD.id AND campaign_id <> NEW.campaign_id)
  OR EXISTS (SELECT 1 FROM treasure WHERE adventure_id = OLD.id AND campaign_id <> NEW.campaign_id)
BEGIN SELECT RAISE(ABORT, 'adventure campaign scope mismatch'); END;
CREATE TRIGGER IF NOT EXISTS trg_encounters_campaign_scope_insert
BEFORE INSERT ON encounters WHEN NEW.adventure_id IS NOT NULL AND NOT EXISTS
  (SELECT 1 FROM adventures WHERE id = NEW.adventure_id AND campaign_id = NEW.campaign_id)
BEGIN SELECT RAISE(ABORT, 'encounter campaign scope mismatch'); END;
CREATE TRIGGER IF NOT EXISTS trg_encounters_campaign_scope_update
BEFORE UPDATE OF campaign_id, adventure_id ON encounters WHEN NEW.adventure_id IS NOT NULL AND NOT EXISTS
  (SELECT 1 FROM adventures WHERE id = NEW.adventure_id AND campaign_id = NEW.campaign_id)
BEGIN SELECT RAISE(ABORT, 'encounter campaign scope mismatch'); END;
CREATE TRIGGER IF NOT EXISTS trg_notes_campaign_scope_insert
BEFORE INSERT ON notes WHEN NEW.adventure_id IS NOT NULL AND NOT EXISTS
  (SELECT 1 FROM adventures WHERE id = NEW.adventure_id AND campaign_id = NEW.campaign_id)
BEGIN SELECT RAISE(ABORT, 'note campaign scope mismatch'); END;
CREATE TRIGGER IF NOT EXISTS trg_notes_campaign_scope_update
BEFORE UPDATE OF campaign_id, adventure_id ON notes WHEN NEW.adventure_id IS NOT NULL AND NOT EXISTS
  (SELECT 1 FROM adventures WHERE id = NEW.adventure_id AND campaign_id = NEW.campaign_id)
BEGIN SELECT RAISE(ABORT, 'note campaign scope mismatch'); END;
CREATE TRIGGER IF NOT EXISTS trg_treasure_campaign_scope_insert
BEFORE INSERT ON treasure WHEN
  (NEW.adventure_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM adventures WHERE id = NEW.adventure_id AND campaign_id = NEW.campaign_id))
  OR (NEW.encounter_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM encounters WHERE id = NEW.encounter_id AND campaign_id = NEW.campaign_id))
BEGIN SELECT RAISE(ABORT, 'treasure campaign scope mismatch'); END;
CREATE TRIGGER IF NOT EXISTS trg_treasure_campaign_scope_update
BEFORE UPDATE OF campaign_id, adventure_id, encounter_id ON treasure WHEN
  (NEW.adventure_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM adventures WHERE id = NEW.adventure_id AND campaign_id = NEW.campaign_id))
  OR (NEW.encounter_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM encounters WHERE id = NEW.encounter_id AND campaign_id = NEW.campaign_id))
BEGIN SELECT RAISE(ABORT, 'treasure campaign scope mismatch'); END;

CREATE TABLE IF NOT EXISTS conditions (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  sort INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS combatants (
  id TEXT PRIMARY KEY,
  encounter_id TEXT NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
  base_type TEXT NOT NULL,
  base_id TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  live_json TEXT NOT NULL,
  sort INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Compendium: full normalized data stored as a JSON blob per row.
-- Scalar columns allow efficient SQL filtering without JSON parsing.
CREATE TABLE IF NOT EXISTS compendium_monsters (
  id TEXT NOT NULL,
  ruleset TEXT NOT NULL DEFAULT '5.5e' CHECK (ruleset IN ('5e', '5.5e')),
  name TEXT NOT NULL,
  name_key TEXT,
  cr TEXT,
  cr_numeric REAL,
  type_key TEXT,
  type_full TEXT,
  size TEXT,
  environment TEXT,
  data_json TEXT NOT NULL,
  content_hash TEXT,
  PRIMARY KEY (id, ruleset)
);

CREATE TABLE IF NOT EXISTS compendium_items (
  id TEXT NOT NULL,
  ruleset TEXT NOT NULL DEFAULT '5.5e' CHECK (ruleset IN ('5e', '5.5e')),
  name TEXT NOT NULL,
  name_key TEXT,
  rarity TEXT,
  type TEXT,
  type_key TEXT,
  attunement INTEGER NOT NULL DEFAULT 0,
  magic INTEGER NOT NULL DEFAULT 0,
  -- Presentation-only values live in the canonical document. Every consumer that needs them also
  -- parses data_json for the rest of the item, so separate columns would be a second authority.
  data_json TEXT NOT NULL,
  content_hash TEXT,
  PRIMARY KEY (id, ruleset)
);

-- Unlike items/monsters, spell text and mechanics genuinely differ between 2014 and 2024 for
-- many same-named spells (e.g. Fireball). id alone is NOT unique across rulesets, same as
-- classes/species/backgrounds/feats below -- the primary key is composite so both can coexist.
CREATE TABLE IF NOT EXISTS compendium_spells (
  id TEXT NOT NULL,
  ruleset TEXT NOT NULL DEFAULT '5.5e' CHECK (ruleset IN ('5e', '5.5e')),
  name TEXT NOT NULL,
  name_key TEXT,
  level INTEGER,
  school TEXT,
  ritual INTEGER NOT NULL DEFAULT 0,
  concentration INTEGER NOT NULL DEFAULT 0,
  components TEXT,
  classes TEXT,
  data_json TEXT NOT NULL,
  content_hash TEXT,
  PRIMARY KEY (id, ruleset)
);

-- Like spells, maneuvers/metamagic/invocations/etc. genuinely differ in text and mechanics
-- between 2014 and 2024 for many same-id talents (e.g. ct_maneuver_ambush). id alone is NOT
-- unique across rulesets -- the primary key is composite so both can coexist.
CREATE TABLE IF NOT EXISTS compendium_class_talents (
  id TEXT NOT NULL,
  ruleset TEXT NOT NULL DEFAULT '5.5e' CHECK (ruleset IN ('5e', '5.5e')),
  name TEXT NOT NULL,
  name_key TEXT,
  kind TEXT NOT NULL,
  data_json TEXT NOT NULL,
  content_hash TEXT,
  PRIMARY KEY (id, ruleset)
);

-- id alone is NOT unique across rulesets: 2014 and 2024 content generate the same id for
-- same-named classes/species/backgrounds/feats (e.g. both produce "c_barbarian"), and these
-- 4 categories -- unlike items/monsters/spells -- must keep fully independent rows per
-- ruleset. The primary key is composite so both can coexist safely.
CREATE TABLE IF NOT EXISTS compendium_classes (
  id TEXT NOT NULL,
  ruleset TEXT NOT NULL DEFAULT '5.5e' CHECK (ruleset IN ('5e', '5.5e')),
  name TEXT NOT NULL,
  name_key TEXT,
  hd INTEGER,
  data_json TEXT NOT NULL,
  content_hash TEXT,
  PRIMARY KEY (id, ruleset)
);

CREATE TABLE IF NOT EXISTS compendium_races (
  id TEXT NOT NULL,
  ruleset TEXT NOT NULL DEFAULT '5.5e' CHECK (ruleset IN ('5e', '5.5e')),
  name TEXT NOT NULL,
  name_key TEXT,
  size TEXT,
  speed INTEGER,
  data_json TEXT NOT NULL,
  content_hash TEXT,
  PRIMARY KEY (id, ruleset)
);

CREATE TABLE IF NOT EXISTS compendium_backgrounds (
  id TEXT NOT NULL,
  ruleset TEXT NOT NULL DEFAULT '5.5e' CHECK (ruleset IN ('5e', '5.5e')),
  name TEXT NOT NULL,
  name_key TEXT,
  data_json TEXT NOT NULL,
  content_hash TEXT,
  PRIMARY KEY (id, ruleset)
);

CREATE TABLE IF NOT EXISTS compendium_feats (
  id TEXT NOT NULL,
  ruleset TEXT NOT NULL DEFAULT '5.5e' CHECK (ruleset IN ('5e', '5.5e')),
  name TEXT NOT NULL,
  name_key TEXT,
  data_json TEXT NOT NULL,
  content_hash TEXT,
  PRIMARY KEY (id, ruleset)
);

CREATE TABLE IF NOT EXISTS compendium_deck_cards (
  id TEXT PRIMARY KEY,
  ruleset TEXT NOT NULL DEFAULT '5.5e' CHECK (ruleset IN ('5e', '5.5e')),
  deck_name TEXT NOT NULL,
  deck_key TEXT NOT NULL,
  card_name TEXT NOT NULL,
  card_key TEXT,
  card_text TEXT,
  sort_index INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS compendium_bastion_spaces (
  id TEXT PRIMARY KEY,
  ruleset TEXT NOT NULL DEFAULT '5.5e' CHECK (ruleset IN ('5e', '5.5e')),
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  squares INTEGER,
  label TEXT,
  sort_index INTEGER NOT NULL DEFAULT 0,
  -- The full imported entry: build and upgrade costs live here, not in their own columns.
  data_json TEXT
);

CREATE TABLE IF NOT EXISTS compendium_bastion_orders (
  id TEXT PRIMARY KEY,
  ruleset TEXT NOT NULL DEFAULT '5.5e' CHECK (ruleset IN ('5e', '5.5e')),
  order_name TEXT NOT NULL,
  order_key TEXT NOT NULL,
  sort_index INTEGER NOT NULL DEFAULT 0,
  data_json TEXT
);

-- Bastion-wide rules from the compendium (e.g. special facility slots by level), one per entry.
CREATE TABLE IF NOT EXISTS compendium_bastion_rules (
  id TEXT PRIMARY KEY,
  ruleset TEXT NOT NULL DEFAULT '5.5e' CHECK (ruleset IN ('5e', '5.5e')),
  name TEXT NOT NULL,
  data_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS compendium_bastion_facilities (
  id TEXT PRIMARY KEY,
  ruleset TEXT NOT NULL DEFAULT '5.5e' CHECK (ruleset IN ('5e', '5.5e')),
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  facility_type TEXT NOT NULL,
  minimum_level INTEGER NOT NULL DEFAULT 0,
  prerequisite TEXT,
  orders_json TEXT NOT NULL DEFAULT '[]',
  space TEXT,
  hirelings INTEGER,
  allow_multiple INTEGER NOT NULL DEFAULT 0,
  description TEXT,
  data_json TEXT NOT NULL
);

-- Campaign-agnostic player-owned characters (not bound to a campaign).
CREATE TABLE IF NOT EXISTS user_characters (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  creation_token TEXT,
  name TEXT NOT NULL DEFAULT '',
  player_name TEXT NOT NULL DEFAULT '',
  ruleset TEXT NOT NULL DEFAULT '5.5e' CHECK (ruleset IN ('5e', '5.5e')),
  class_name TEXT NOT NULL DEFAULT '',
  species TEXT NOT NULL DEFAULT '',
  level INTEGER NOT NULL DEFAULT 1,
  hp_max INTEGER NOT NULL DEFAULT 0,
  hp_current INTEGER NOT NULL DEFAULT 0,
  ac INTEGER NOT NULL DEFAULT 10,
  speed INTEGER NOT NULL DEFAULT 30,
  str_score INTEGER,
  dex_score INTEGER,
  con_score INTEGER,
  int_score INTEGER,
  wis_score INTEGER,
  cha_score INTEGER,
  color TEXT,
  death_saves_success INTEGER,
  death_saves_fail INTEGER,
  is_dead INTEGER NOT NULL DEFAULT 0 CHECK(is_dead IN (0,1)),
  image_url TEXT,
  image_updated_at INTEGER,
  character_data_json TEXT,
  -- Live state and app-worked stats, outside the data blob (lib/sheetLiveColumns.ts).
  live_json TEXT NOT NULL DEFAULT '{}',
  derived_hp_max INTEGER,
  derived_speed INTEGER,
  shared_notes TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0, 1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS user_workspace_preferences (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace TEXT NOT NULL,
  data_json TEXT NOT NULL,
  PRIMARY KEY (user_id, workspace)
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  passhash TEXT NOT NULL,
  name TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  last_login_at INTEGER,
  text_scale REAL NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  csrf_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id, revoked_at, expires_at);

CREATE TABLE IF NOT EXISTS auth_login_limits (
  bucket_key TEXT PRIMARY KEY,
  attempt_count INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_audit_log (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  username TEXT,
  event TEXT NOT NULL,
  client_ip TEXT NOT NULL,
  detail_json TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auth_audit_created ON auth_audit_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_auth_audit_user ON auth_audit_log(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS campaign_membership (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('dm', 'player')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(campaign_id, user_id)
);

CREATE TABLE IF NOT EXISTS initiative_prompts (
  combatant_id TEXT PRIMARY KEY REFERENCES combatants(id) ON DELETE CASCADE,
  encounter_id TEXT NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  character_id TEXT NOT NULL REFERENCES user_characters(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS party_inventory (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT 'New Item',
  quantity INTEGER NOT NULL DEFAULT 1,
  weight REAL,
  notes TEXT NOT NULL DEFAULT '',
  source TEXT,
  item_id TEXT,
  rarity TEXT,
  type TEXT,
  description TEXT,
  -- Full portable item state (JSON) carried through a character <-> stash
  -- transfer so player customizations (edited damage/AC, remaining charges,
  -- stored spells) survive the round trip. NULL for rows created before this
  -- column and for the plain create/edit routes.
  payload_json TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS bastions (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 0,
  walled INTEGER NOT NULL DEFAULT 0,
  defenders_armed INTEGER NOT NULL DEFAULT 0,
  defenders_unarmed INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  maintain_order INTEGER NOT NULL DEFAULT 0,
  facilities_json TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS bastion_players (
  bastion_id TEXT NOT NULL REFERENCES bastions(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  PRIMARY KEY (bastion_id, player_id)
);

CREATE TABLE IF NOT EXISTS bastion_characters (
  bastion_id TEXT NOT NULL REFERENCES bastions(id) ON DELETE CASCADE,
  character_id TEXT NOT NULL REFERENCES user_characters(id) ON DELETE CASCADE,
  PRIMARY KEY (bastion_id, character_id)
);

CREATE INDEX IF NOT EXISTS idx_adventures_campaign   ON adventures(campaign_id);
CREATE INDEX IF NOT EXISTS idx_encounters_adventure  ON encounters(adventure_id);
CREATE INDEX IF NOT EXISTS idx_encounters_campaign   ON encounters(campaign_id);
CREATE INDEX IF NOT EXISTS idx_inpcs_campaign        ON inpcs(campaign_id);
CREATE INDEX IF NOT EXISTS idx_notes_campaign        ON notes(campaign_id);
CREATE INDEX IF NOT EXISTS idx_notes_adventure       ON notes(adventure_id);
CREATE INDEX IF NOT EXISTS idx_treasure_campaign     ON treasure(campaign_id);
CREATE INDEX IF NOT EXISTS idx_treasure_adventure    ON treasure(adventure_id);
CREATE INDEX IF NOT EXISTS idx_conditions_campaign_key ON conditions(campaign_id, key);
CREATE INDEX IF NOT EXISTS idx_combatants_encounter  ON combatants(encounter_id);
CREATE INDEX IF NOT EXISTS idx_combatants_base       ON combatants(base_type, base_id);
CREATE INDEX IF NOT EXISTS idx_membership_user       ON campaign_membership(user_id);
CREATE INDEX IF NOT EXISTS idx_players_user          ON players(user_id);
CREATE INDEX IF NOT EXISTS idx_players_campaign      ON players(campaign_id);
CREATE INDEX IF NOT EXISTS idx_players_character     ON players(character_id) WHERE character_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_initiative_prompts_character ON initiative_prompts(character_id, created_at);
CREATE INDEX IF NOT EXISTS idx_initiative_prompts_encounter ON initiative_prompts(encounter_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_players_campaign_character ON players(campaign_id, character_id) WHERE character_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_compmon_name          ON compendium_monsters(name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_compmon_typekey       ON compendium_monsters(type_key);
CREATE INDEX IF NOT EXISTS idx_compmon_size          ON compendium_monsters(size);
CREATE INDEX IF NOT EXISTS idx_compmon_cr            ON compendium_monsters(cr_numeric);
CREATE INDEX IF NOT EXISTS idx_compitem_name         ON compendium_items(name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_compitem_name_key     ON compendium_items(name_key);
CREATE INDEX IF NOT EXISTS idx_compitem_filter       ON compendium_items(ruleset, type_key, name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_compspell_name        ON compendium_spells(name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_compspell_name_key    ON compendium_spells(name_key);
CREATE INDEX IF NOT EXISTS idx_compspell_level       ON compendium_spells(level);
CREATE INDEX IF NOT EXISTS idx_compspell_filter      ON compendium_spells(ruleset, level, name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_compclasstalent_name  ON compendium_class_talents(name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_compclasstalent_kind  ON compendium_class_talents(kind);
CREATE INDEX IF NOT EXISTS idx_compclass_name        ON compendium_classes(name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_comprace_name         ON compendium_races(name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_compbg_name           ON compendium_backgrounds(name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_compfeat_name         ON compendium_feats(name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_compdeck_deck         ON compendium_deck_cards(deck_key, sort_index);
CREATE INDEX IF NOT EXISTS idx_compbastion_space_key ON compendium_bastion_spaces(name_key);
CREATE INDEX IF NOT EXISTS idx_compbastion_order_key ON compendium_bastion_orders(order_key);
CREATE INDEX IF NOT EXISTS idx_compbastion_fac_type  ON compendium_bastion_facilities(facility_type, minimum_level);
CREATE INDEX IF NOT EXISTS idx_compbastion_fac_name  ON compendium_bastion_facilities(name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_uchars_user           ON user_characters(user_id);
CREATE INDEX IF NOT EXISTS idx_party_inventory_campaign ON party_inventory(campaign_id);
CREATE INDEX IF NOT EXISTS idx_bastions_campaign     ON bastions(campaign_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_bastion_players_player ON bastion_players(player_id);
CREATE INDEX IF NOT EXISTS idx_bastion_characters_character ON bastion_characters(character_id);

-- Indexes to support nextSortFor()
CREATE INDEX IF NOT EXISTS idx_adventures_sort       ON adventures(campaign_id, sort DESC);
CREATE INDEX IF NOT EXISTS idx_encounters_sort       ON encounters(adventure_id, sort DESC);
CREATE INDEX IF NOT EXISTS idx_notes_campaign_sort   ON notes(campaign_id, sort DESC);
CREATE INDEX IF NOT EXISTS idx_notes_adventure_sort  ON notes(adventure_id, sort DESC);
CREATE INDEX IF NOT EXISTS idx_treasure_campaign_sort ON treasure(campaign_id, sort DESC);
CREATE INDEX IF NOT EXISTS idx_treasure_adventure_sort ON treasure(adventure_id, sort DESC);
CREATE INDEX IF NOT EXISTS idx_adventures_order ON adventures(campaign_id, COALESCE(sort, 9999), updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_encounters_order ON encounters(adventure_id, COALESCE(sort, 9999), updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_notes_campaign_order ON notes(campaign_id, COALESCE(sort, 9999), updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_notes_adventure_order ON notes(adventure_id, COALESCE(sort, 9999), updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_treasure_campaign_order ON treasure(campaign_id, COALESCE(sort, 9999), updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_treasure_adventure_order ON treasure(adventure_id, COALESCE(sort, 9999), updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_treasure_encounter_order ON treasure(encounter_id, COALESCE(sort, 9999), updated_at DESC);

-- Reads of campaign players: a linked player's live state from its sheet (lib/playerRowsView.ts).
${PLAYER_ROWS_VIEW_SQL.replace("CREATE VIEW", "CREATE VIEW IF NOT EXISTS")};

`;
