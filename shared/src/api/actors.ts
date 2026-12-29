type ActorId = string;

export interface ActorConditionInstanceDto {
  key: string;
  casterId?: string | null;
  hexAbility?: "str" | "dex" | "con" | "int" | "wis" | "cha";
  concentrationId?: string | null;
  [k: string]: unknown;
}

export interface ActorDeathSavesDto {
  success: number;
  fail: number;
}

export interface ActorOverridesDto {
  tempHp: number;
  acBonus: number;
  hpMaxBonus: number;
  inspiration?: boolean;
  abilityScores?: {
    str?: number | undefined;
    dex?: number | undefined;
    con?: number | undefined;
    int?: number | undefined;
    wis?: number | undefined;
    cha?: number | undefined;
  } | undefined;
}

export interface CharacterCampaignAssignmentDto {
  id: string;
  campaignId: string;
  campaignName: string;
  playerId: string | null;
}

interface CharacterSheetSnapshotDto {
  name: string;
  playerName: string;
  ruleset: "5e" | "5.5e";
  className: string;
  species: string;
  level: number;
  hpMax: number;
  ac: number;
  speed: number;
  strScore: number | null;
  dexScore: number | null;
  conScore: number | null;
  intScore: number | null;
  wisScore: number | null;
  chaScore: number | null;
  color: string | null;
  /** HP maximum and speed as the player's app works them out (items, feats), when it has. */
  derivedHpMax?: number | null;
  derivedSpeed?: number | null;
}

interface CharacterSheetLiveDto {
  hpCurrent: number;
  conditions: ActorConditionInstanceDto[];
  overrides?: ActorOverridesDto;
  isDead?: boolean;
  deathSaves?: ActorDeathSavesDto;
}

export interface CharacterSheetDto {
  id: ActorId;
  userId: ActorId;
  imageUrl: string | null;
  sharedNotes: string;
  characterData: Record<string, unknown> | null;
  campaigns: CharacterCampaignAssignmentDto[];
  binderIdentity?: { binderId: string; binderName: string } | null;
  isActive: boolean;
  campaignSharedNotes?: string;
  sheet: CharacterSheetSnapshotDto;
  live: CharacterSheetLiveDto;
  /**
   * Opaque revision of `characterData.inventory` + `.inventoryContainers` as the
   * server currently stores them. Echo it back as `expectedInventoryRev` on a
   * `PUT /api/me/characters/:id` that changes inventory so a concurrent edit
   * from another device or a DM treasure award is rejected (409) instead of
   * being silently overwritten.
   */
  inventoryRev?: string;
  /** Opaque revision for spell slots, preparation, tracked spells and concentration. */
  spellStateRev?: string;
  createdAt?: number;
  updatedAt?: number;
}

interface CampaignCharacterSheetDto {
  savingThrowProficiencies?: string[];
  playerName: string;
  characterName: string;
  class: string;
  species: string;
  level: number;
  hpMax: number;
  ac: number;
  syncedAc?: number;
  /** Speed with the player's conditions applied (what to show). */
  speed?: number;
  /** Speed as stored, before conditions (what to edit). */
  baseSpeed?: number;
  str?: number;
  dex?: number;
  con?: number;
  int?: number;
  wis?: number;
  cha?: number;
  color?: string | null;
}

interface CampaignCharacterLiveDto {
  hpCurrent: number;
  conditions: ActorConditionInstanceDto[];
  overrides?: ActorOverridesDto;
  isDead?: boolean;
  deathSaves?: ActorDeathSavesDto;
  concentrationSpell?: string | null;
}

/** One creature on a player's character sheet, as the DM's lists show it. */
export interface PlayerCreatureDto {
  id: string;
  monsterId: string;
  name: string;
  /** What the player calls its role ("Familiar"). */
  label?: string;
  hpMax: number;
  hpCurrent: number;
  ac: number;
}

export interface CampaignCharacterDto {
  id: ActorId;
  campaignId: ActorId;
  userId?: string | null;
  characterId?: string | null;
  imageUrl?: string | null;
  sharedNotes?: string;
  creatures?: PlayerCreatureDto[];
  sheet: CampaignCharacterSheetDto;
  live: CampaignCharacterLiveDto;
  createdAt?: number;
  updatedAt?: number;
}

type EncounterActorBaseTypeDto = "player" | "monster" | "inpc" | "world";

interface EncounterActorSnapshotDto {
  name: string;
  label: string;
  playerName?: string;
  friendly: boolean;
  color: string;
  hpMax: number | null;
  hpDetails: string | null;
  ac: number | null;
  acDetails: string | null;
  attackOverrides: unknown | null;
  description?: string;
}

interface EncounterActorLiveDto {
  initiative: number | null;
  hpCurrent: number | null;
  conditions: ActorConditionInstanceDto[];
  overrides?: ActorOverridesDto;
  isDead?: boolean;
  deathSaves?: ActorDeathSavesDto | null;
  usedReaction?: boolean;
  usedLegendaryActions?: number;
  usedLegendaryResistances?: number;
  usedSpellSlots?: Record<string, number>;
}

/** Marks a combatant as a player's own creature: whose it is, and which one on their sheet. */
export interface CompanionLinkDto {
  playerId: ActorId;
  creatureId: string;
  /** Takes its turn right after its owner instead of rolling initiative. */
  actsAfterOwner?: boolean;
}

export interface EncounterActorDto {
  id: ActorId;
  encounterId: ActorId;
  baseType: EncounterActorBaseTypeDto;
  baseId: ActorId;
  baseRuleset?: "5e" | "5.5e";
  companion?: CompanionLinkDto;
  snapshot: EncounterActorSnapshotDto;
  live: EncounterActorLiveDto;
  createdAt?: number;
  updatedAt?: number;
}

export interface FlatCharacterSheetDto {
  id: string;
  userId: string;
  name: string;
  playerName: string;
  ruleset: "5e" | "5.5e";
  className: string;
  species: string;
  level: number;
  hpMax: number;
  hpCurrent: number;
  ac: number;
  speed: number;
  strScore: number | null;
  dexScore: number | null;
  conScore: number | null;
  intScore: number | null;
  wisScore: number | null;
  chaScore: number | null;
  color: string | null;
  derivedHpMax?: number | null;
  derivedSpeed?: number | null;
  imageUrl: string | null;
  characterData: Record<string, unknown> | null;
  isActive: boolean;
  campaigns: CharacterCampaignAssignmentDto[];
  binderIdentity?: { binderId: string; binderName: string } | null;
  campaignSharedNotes?: string;
  conditions?: ActorConditionInstanceDto[];
  overrides?: ActorOverridesDto;
  isDead?: boolean;
  deathSaves?: ActorDeathSavesDto;
  sharedNotes?: string;
  /** See {@link CharacterSheetDto.inventoryRev}. */
  inventoryRev?: string;
  spellStateRev?: string;
  createdAt?: number;
  updatedAt?: number;
}

export interface FlatCampaignCharacterDto {
  creatures?: PlayerCreatureDto[];
  savingThrowProficiencies?: string[];
  id: string;
  campaignId: string;
  userId?: string | null;
  characterId?: string | null;
  playerName: string;
  characterName: string;
  class: string;
  species: string;
  level: number;
  hpMax: number;
  hpCurrent: number;
  ac: number;
  syncedAc?: number;
  speed?: number;
  baseSpeed?: number;
  str?: number;
  dex?: number;
  con?: number;
  int?: number;
  wis?: number;
  cha?: number;
  overrides?: ActorOverridesDto;
  conditions?: ActorConditionInstanceDto[];
  isDead?: boolean;
  deathSaves?: ActorDeathSavesDto;
  color?: string | null;
  imageUrl?: string | null;
  sharedNotes?: string;
  concentrationSpell?: string | null;
  createdAt?: number;
  updatedAt?: number;
}

export interface FlatEncounterActorDto {
  id: string;
  encounterId: string;
  baseType: EncounterActorBaseTypeDto;
  baseId: string;
  baseRuleset?: "5e" | "5.5e";
  companion?: CompanionLinkDto;
  name: string;
  playerName?: string;
  label: string;
  color: string;
  initiative: number | null;
  friendly: boolean;
  overrides?: ActorOverridesDto;
  hpCurrent: number | null;
  hpMax: number | null;
  hpDetails: string | null;
  ac: number | null;
  acDetails: string | null;
  attackOverrides: unknown | null;
  description?: string;
  conditions: ActorConditionInstanceDto[];
  isDead?: boolean;
  deathSaves?: ActorDeathSavesDto | null;
  usedReaction?: boolean;
  usedLegendaryActions?: number;
  usedLegendaryResistances?: number;
  usedSpellSlots?: Record<string, number>;
  createdAt?: number;
  updatedAt?: number;
}

export function flattenCharacterSheetDto(dto: CharacterSheetDto): FlatCharacterSheetDto {
  const flat: FlatCharacterSheetDto = {
    id: dto.id,
    userId: dto.userId,
    name: dto.sheet.name,
    playerName: dto.sheet.playerName,
    ruleset: dto.sheet.ruleset,
    className: dto.sheet.className,
    species: dto.sheet.species,
    level: dto.sheet.level,
    hpMax: dto.sheet.hpMax,
    hpCurrent: dto.live.hpCurrent,
    ac: dto.sheet.ac,
    speed: dto.sheet.speed,
    strScore: dto.sheet.strScore,
    dexScore: dto.sheet.dexScore,
    conScore: dto.sheet.conScore,
    intScore: dto.sheet.intScore,
    wisScore: dto.sheet.wisScore,
    chaScore: dto.sheet.chaScore,
    color: dto.sheet.color,
    derivedHpMax: dto.sheet.derivedHpMax ?? null,
    derivedSpeed: dto.sheet.derivedSpeed ?? null,
    imageUrl: dto.imageUrl,
    characterData: dto.characterData,
    isActive: dto.isActive,
    campaigns: dto.campaigns,
    conditions: dto.live.conditions,
    sharedNotes: dto.sharedNotes,
  };
  if (dto.binderIdentity !== undefined) flat.binderIdentity = dto.binderIdentity;
  if (dto.campaignSharedNotes !== undefined) flat.campaignSharedNotes = dto.campaignSharedNotes;
  if (dto.live.overrides !== undefined) flat.overrides = dto.live.overrides;
  if (dto.live.isDead !== undefined) flat.isDead = dto.live.isDead;
  if (dto.live.deathSaves !== undefined) flat.deathSaves = dto.live.deathSaves;
  if (dto.inventoryRev !== undefined) flat.inventoryRev = dto.inventoryRev;
  if (dto.spellStateRev !== undefined) flat.spellStateRev = dto.spellStateRev;
  if (dto.createdAt !== undefined) flat.createdAt = dto.createdAt;
  if (dto.updatedAt !== undefined) flat.updatedAt = dto.updatedAt;
  return flat;
}

export function flattenCampaignCharacterDto(dto: CampaignCharacterDto): FlatCampaignCharacterDto {
  const flat: FlatCampaignCharacterDto = {
    id: dto.id,
    campaignId: dto.campaignId,
    playerName: dto.sheet.playerName,
    characterName: dto.sheet.characterName,
    class: dto.sheet.class,
    species: dto.sheet.species,
    level: dto.sheet.level,
    hpMax: dto.sheet.hpMax,
    hpCurrent: dto.live.hpCurrent,
    ac: dto.sheet.ac,
    conditions: dto.live.conditions,
  };
  if (dto.sheet.savingThrowProficiencies !== undefined) flat.savingThrowProficiencies = dto.sheet.savingThrowProficiencies;
  if (dto.sheet.syncedAc !== undefined) flat.syncedAc = dto.sheet.syncedAc;
  if (dto.sheet.speed !== undefined) flat.speed = dto.sheet.speed;
  if (dto.sheet.baseSpeed !== undefined) flat.baseSpeed = dto.sheet.baseSpeed;
  if (dto.sheet.str !== undefined) flat.str = dto.sheet.str;
  if (dto.sheet.dex !== undefined) flat.dex = dto.sheet.dex;
  if (dto.sheet.con !== undefined) flat.con = dto.sheet.con;
  if (dto.sheet.int !== undefined) flat.int = dto.sheet.int;
  if (dto.sheet.wis !== undefined) flat.wis = dto.sheet.wis;
  if (dto.sheet.cha !== undefined) flat.cha = dto.sheet.cha;
  if (dto.userId !== undefined) flat.userId = dto.userId;
  if (dto.characterId !== undefined) flat.characterId = dto.characterId;
  if (dto.live.overrides !== undefined) flat.overrides = dto.live.overrides;
  if (dto.live.isDead !== undefined) flat.isDead = dto.live.isDead;
  if (dto.live.deathSaves !== undefined) flat.deathSaves = dto.live.deathSaves;
  if (dto.sheet.color !== undefined) flat.color = dto.sheet.color;
  if (dto.imageUrl !== undefined) flat.imageUrl = dto.imageUrl;
  if (dto.sharedNotes !== undefined) flat.sharedNotes = dto.sharedNotes;
  if (dto.creatures !== undefined) flat.creatures = dto.creatures;
  if (dto.live.concentrationSpell !== undefined) flat.concentrationSpell = dto.live.concentrationSpell;
  if (dto.createdAt !== undefined) flat.createdAt = dto.createdAt;
  if (dto.updatedAt !== undefined) flat.updatedAt = dto.updatedAt;
  return flat;
}

export function flattenEncounterActorDto(dto: EncounterActorDto): FlatEncounterActorDto {
  const flat: FlatEncounterActorDto = {
    id: dto.id,
    encounterId: dto.encounterId,
    baseType: dto.baseType,
    baseId: dto.baseId,
    ...(dto.baseRuleset ? { baseRuleset: dto.baseRuleset } : {}),
    name: dto.snapshot.name,
    label: dto.snapshot.label,
    color: dto.snapshot.color,
    initiative: dto.live.initiative,
    friendly: dto.snapshot.friendly,
    hpCurrent: dto.live.hpCurrent,
    hpMax: dto.snapshot.hpMax,
    hpDetails: dto.snapshot.hpDetails,
    ac: dto.snapshot.ac,
    acDetails: dto.snapshot.acDetails,
    attackOverrides: dto.snapshot.attackOverrides,
    conditions: dto.live.conditions,
  };
  if (dto.companion !== undefined) flat.companion = dto.companion;
  if (dto.snapshot.description !== undefined) flat.description = dto.snapshot.description;
  if (dto.snapshot.playerName !== undefined) flat.playerName = dto.snapshot.playerName;
  if (dto.live.overrides !== undefined) flat.overrides = dto.live.overrides;
  if (dto.live.isDead !== undefined) flat.isDead = dto.live.isDead;
  if (dto.live.deathSaves !== undefined) flat.deathSaves = dto.live.deathSaves;
  if (dto.live.usedReaction !== undefined) flat.usedReaction = dto.live.usedReaction;
  if (dto.live.usedLegendaryActions !== undefined) flat.usedLegendaryActions = dto.live.usedLegendaryActions;
  if (dto.live.usedLegendaryResistances !== undefined) flat.usedLegendaryResistances = dto.live.usedLegendaryResistances;
  if (dto.live.usedSpellSlots !== undefined) flat.usedSpellSlots = dto.live.usedSpellSlots;
  if (dto.createdAt !== undefined) flat.createdAt = dto.createdAt;
  if (dto.updatedAt !== undefined) flat.updatedAt = dto.updatedAt;
  return flat;
}
