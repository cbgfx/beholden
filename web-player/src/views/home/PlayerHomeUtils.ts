
import {
  CHARACTER_EXPORT_FORMAT,
  CHARACTER_EXPORT_VERSION,
  CharacterExportV2Schema,
} from "@beholden/shared/domain/characterExport";
import { hpProgressionHistoryProblem } from "@beholden/shared/domain/progressionHp";

const LS_KEY = "beholden:lastOpened";
export { CHARACTER_EXPORT_FORMAT, CHARACTER_EXPORT_VERSION };

export function readLastOpened(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(LS_KEY) ?? "{}"); } catch { return {}; }
}

export function touchLastOpened(id: string) {
  const map = readLastOpened();
  map[id] = Date.now();
  localStorage.setItem(LS_KEY, JSON.stringify(map));
}

export interface Campaign {
  id: string;
  name: string;
  color?: string | null;
  updatedAt: number;
  playerCount: number;
  imageUrl: string | null;
}

interface CharacterCampaign {
  id: string;
  campaignId: string;
  campaignName: string;
  playerId: string | null;
}

export interface UserCharacter {
  id: string;
  name: string;
  playerName: string;
  ruleset?: "5e" | "5.5e";
  className: string;
  species: string;
  level: number;
  hpMax: number;
  hpCurrent: number;
  /** The maximum the app worked out from items and feats, sent with the character. */
  derivedHpMax?: number | null;
  characterData?: Record<string, unknown> | null;
  ac: number;
  color: string | null;
  imageUrl: string | null;
  isActive: boolean;
  campaigns: CharacterCampaign[];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function optionalString(value: unknown): string | undefined {
  if (value == null) return undefined;
  const text = String(value).trim();
  return text ? text : undefined;
}

function normalizeRuleset(value: unknown): "5e" | "5.5e" {
  const normalized = optionalString(value)?.toLowerCase().replace(/\s+/gu, "");
  if (normalized === "5e" || normalized === "2014" || normalized === "5.0e") return "5e";
  if (normalized === "5.5e" || normalized === "2024") return "5.5e";
  return "5.5e";
}

function intOrFallback(value: unknown, fallback: number): number {
  const parsed = Math.round(Number(value));
  return Number.isFinite(parsed) ? parsed : fallback;
}

function positiveIntOrUndefined(value: unknown): number | undefined {
  const parsed = Math.round(Number(value));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function parseAbilityScore(value: unknown): number | null | undefined {
  if (value === null) return null;
  if (value === undefined) return undefined;
  const parsed = Math.round(Number(value));
  if (!Number.isFinite(parsed)) return undefined;
  return clamp(parsed, 1, 30);
}

function parseCharacterData(value: unknown): Record<string, unknown> | null | undefined {
  if (value === null) return null;
  return asRecord(value) ?? undefined;
}

function normalizeCompendiumName(value: unknown): string | undefined {
  const text = optionalString(value);
  if (!text) return undefined;
  return text
    .replace(/^[a-z]+_+/i, "")
    .replace(/[_:-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function primaryClassRecord(characterData: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  const classes = characterData?.classes;
  if (!Array.isArray(classes)) return null;
  return classes.map(asRecord).find(Boolean) ?? null;
}

function calcBaseHp(hitDie: number, level: number, conMod: number): number {
  return Math.max(1, hitDie + conMod + Math.max(0, level - 1) * (Math.floor(hitDie / 2) + 1 + conMod));
}

function finalizeDerivedSheetSummaries(raw: Record<string, unknown>, characterData: Record<string, unknown> | null | undefined): { ac: number; speed: number } {
  void characterData;
  return {
    ac: intOrFallback(raw.ac, 10),
    speed: intOrFallback(raw.speed, 30),
  };
}

function cloneCharacterDataWithFixes(
  characterData: Record<string, unknown> | null | undefined,
  className: string | undefined,
  hitDie: number | undefined,
): Record<string, unknown> | null | undefined {
  if (characterData === null) return null;
  if (!characterData) return characterData;

  const next: Record<string, unknown> = { ...characterData };
  if (hitDie && !positiveIntOrUndefined(next.hd)) next.hd = hitDie;

  if (Array.isArray(next.classes) && next.classes.length > 0) {
    next.classes = next.classes.map((entry, index) => {
      const record = asRecord(entry);
      if (!record || index > 0) return entry;
      return {
        ...record,
        className: optionalString(record.className) ?? className ?? normalizeCompendiumName(record.classId),
      };
    });
  }

  return next;
}

export function normalizeCharacterTransfer(
  raw: Record<string, unknown>,
  options: { repairLegacyDerivedHpExport?: boolean } = {},
): Record<string, unknown> {
  const characterData = parseCharacterData(raw.characterData);
  const primaryClass = primaryClassRecord(characterData);
  const name = optionalString(raw.name);
  const rawClassName = optionalString(raw.className);
  const className =
    rawClassName && rawClassName !== name
      ? rawClassName
      : optionalString(primaryClass?.className) ?? normalizeCompendiumName(primaryClass?.classId) ?? rawClassName;
  const species =
    optionalString(raw.species)
      ?? normalizeCompendiumName(characterData?.raceName ?? characterData?.raceId ?? characterData?.speciesId);
  const hitDie = positiveIntOrUndefined(characterData?.hd);
  const level = clamp(intOrFallback(raw.level, intOrFallback(primaryClass?.level, 1)), 1, 20);
  const conScore = parseAbilityScore(raw.conScore);
  const conMod = conScore == null ? 0 : Math.floor((conScore - 10) / 2);
  const importedHpMax = Math.max(0, intOrFallback(raw.hpMax, 0));
  const inferredBaseHp = hitDie ? calcBaseHp(hitDie, level, conMod) : 0;
  // An export made since the worked-out stats moved into their own columns carries them beside the
  // character rather than inside its data; older ones still have them in the data.
  const storedDerivedHpMax = Number(characterData?.derivedHpMax ?? raw.derivedHpMax);
  const isLegacyDerivedHpPromotion =
    options.repairLegacyDerivedHpExport === true
    && inferredBaseHp > 0
    && importedHpMax > inferredBaseHp
    && Number.isFinite(storedDerivedHpMax)
    && importedHpMax === Math.floor(storedDerivedHpMax);
  const hpMax = isLegacyDerivedHpPromotion
    ? inferredBaseHp
    : importedHpMax;
  const effectiveHpMax = Number.isFinite(storedDerivedHpMax) && storedDerivedHpMax >= 1
    ? Math.floor(storedDerivedHpMax)
    : hpMax;
  const hpCurrent = clamp(Math.max(0, intOrFallback(raw.hpCurrent, effectiveHpMax || hpMax)), 0, Math.max(effectiveHpMax, hpMax));
  const finalized = finalizeDerivedSheetSummaries({ ...raw, className, species, level }, characterData);

  return {
    ...raw,
    className,
    species,
    level,
    // hpMax is the character's persisted base maximum. derivedHpMax is only
    // used to validate the current-HP snapshot during transfer; promoting it
    // to hpMax would make feat/item bonuses get applied again after import.
    hpMax,
    hpCurrent,
    ac: finalized.ac,
    speed: finalized.speed,
    characterData: cloneCharacterDataWithFixes(characterData, className, hitDie || undefined),
  };
}

export function buildCharacterCreatePayload(raw: unknown): Record<string, unknown> {
  const root = asRecord(raw);
  if (!root) throw new Error("Import file must be a JSON object.");
  const wrappedCharacter = asRecord(root.character);
  if (wrappedCharacter) {
    if (root.format !== CHARACTER_EXPORT_FORMAT) throw new Error("Unsupported character export format.");
    const version = Number(root.version);
    if (!Number.isInteger(version) || version < 1 || version > CHARACTER_EXPORT_VERSION) {
      throw new Error(`Unsupported character export version: ${String(root.version)}.`);
    }
    if (root.exportedAt !== undefined && (typeof root.exportedAt !== "string" || !Number.isFinite(Date.parse(root.exportedAt)))) {
      throw new Error("Character export has an invalid exportedAt timestamp.");
    }
  }
  const currentDocument = root.format === CHARACTER_EXPORT_FORMAT && root.version === CHARACTER_EXPORT_VERSION
    ? CharacterExportV2Schema.safeParse(root)
    : null;
  if (currentDocument && !currentDocument.success) {
    const issue = currentDocument.error.issues[0];
    throw new Error(`Invalid character export${issue?.path.length ? ` at ${issue.path.join(".")}` : ""}: ${issue?.message ?? "schema validation failed"}.`);
  }
  const isLegacyBeholdenExport =
    wrappedCharacter != null
    && root.format === CHARACTER_EXPORT_FORMAT
    && root.version === 1;
  const candidate = normalizeCharacterTransfer(currentDocument?.success ? currentDocument.data.character : wrappedCharacter ?? root, {
    repairLegacyDerivedHpExport: isLegacyBeholdenExport,
  });
  const name = optionalString(candidate.name);
  if (!name) throw new Error("Import file is missing `name`.");

  let hpMax = Math.max(0, intOrFallback(candidate.hpMax, 0));
  const level = clamp(intOrFallback(candidate.level, 1), 1, 20);
  // Older v2 exports sometimes replaced authored HP with an average calculation.
  // Restore from the complete, validated progression history, never from a hit-die guess.
  const transferData = parseCharacterData(candidate.characterData);
  const history = transferData?.hpProgressionHistory;
  const recordedHp = Array.isArray(history) ? Number(history.at(-1)?.baseHpMaxAfter) : NaN;
  if (Number.isInteger(recordedHp) && recordedHp > 0 && hpProgressionHistoryProblem(transferData, level, recordedHp) === null) hpMax = recordedHp;
  const hpCurrent = Math.max(0, intOrFallback(candidate.hpCurrent, hpMax));

  return {
    name,
    restoreFromExport: true,
    ruleset: normalizeRuleset(candidate.ruleset),
    playerName: optionalString(candidate.playerName),
    className: optionalString(candidate.className),
    species: optionalString(candidate.species),
    level,
    hpMax,
    hpCurrent,
    ac: intOrFallback(candidate.ac, 10),
    speed: intOrFallback(candidate.speed, 30),
    strScore: parseAbilityScore(candidate.strScore),
    dexScore: parseAbilityScore(candidate.dexScore),
    conScore: parseAbilityScore(candidate.conScore),
    intScore: parseAbilityScore(candidate.intScore),
    wisScore: parseAbilityScore(candidate.wisScore),
    chaScore: parseAbilityScore(candidate.chaScore),
    color: optionalString(candidate.color),
    characterData: withTransferredDerivedStats(parseCharacterData(candidate.characterData), candidate),
    ...(Array.isArray(candidate.conditions) ? { conditions: candidate.conditions } : {}),
    ...(asRecord(candidate.overrides) ? { overrides: candidate.overrides } : {}),
    ...(asRecord(candidate.deathSaves) ? { deathSaves: candidate.deathSaves } : {}),
    ...(typeof candidate.sharedNotes === "string" ? { sharedNotes: candidate.sharedNotes } : {}),
    ...(typeof candidate.isActive === "boolean" ? { isActive: candidate.isActive } : {}),
  };
}

/**
 * Hands an export's worked-out stats to the server in the character's data, which is where it takes
 * them out of and puts them in their own columns (server lib/sheetLiveColumns.ts). Without this an
 * imported character shows its base maximum until its sheet is opened and works them out again.
 */
function withTransferredDerivedStats(
  data: Record<string, unknown> | null | undefined,
  candidate: Record<string, unknown>,
): Record<string, unknown> | null | undefined {
  const derivedHpMax = Number(candidate.derivedHpMax ?? data?.derivedHpMax);
  const derivedSpeed = Number(candidate.derivedSpeed ?? data?.derivedSpeed);
  const hasHpMax = Number.isFinite(derivedHpMax) && derivedHpMax >= 1;
  const hasSpeed = Number.isFinite(derivedSpeed) && derivedSpeed >= 0;
  if (!hasHpMax && !hasSpeed) return data;
  return {
    ...(data ?? {}),
    ...(hasHpMax ? { derivedHpMax: Math.floor(derivedHpMax) } : {}),
    ...(hasSpeed ? { derivedSpeed: Math.floor(derivedSpeed) } : {}),
  };
}

function sanitizeFilenamePart(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "character";
}

export function buildExportFilename(name: string): string {
  const stamp = new Date().toISOString().slice(0, 10);
  return `${sanitizeFilenamePart(name)}-${stamp}.json`;
}
