import {
  deriveHitPointMaxBonusFromEffects,
  parseFeatureEffects,
} from "@/domain/character/parseFeatureEffects";
import type { StructuredFeatMechanicsLike } from "@/domain/character/structuredFeatureEffects";

export interface FeatEffectDetailLike {
  id?: string | null;
  name: string;
  text?: string | null;
  parsed?: StructuredFeatMechanicsLike | null;
}

export function deriveFeatHitPointMaxBonus(
  feats: Array<FeatEffectDetailLike | null | undefined>,
  level: number,
): number {
  const parsed = feats.flatMap((feat, index) => {
    if (!feat) return [];
    return [parseFeatureEffects({
      source: {
        id: feat.id ?? `feat:${index}`,
        kind: "feat",
        name: feat.name,
        text: feat.text ?? "",
      },
      text: feat.text ?? "",
      featMechanics: feat.parsed,
    })];
  });

  return deriveHitPointMaxBonusFromEffects(parsed, { level });
}

export function deriveFeatHitPointMaxParts(feats: Array<FeatEffectDetailLike | null | undefined>): { flat: number; multiplier: number } {
  const flat = deriveFeatHitPointMaxBonus(feats, 0);
  return { flat, multiplier: deriveFeatHitPointMaxBonus(feats, 1) - flat };
}

export function recordedFeatHpBonus(effects: Array<{ flat?: number; multiplier?: number }>, level: number): number {
  return effects.reduce((sum, effect) => sum + (Number(effect.flat) || 0) + (Number(effect.multiplier) || 0) * level, 0);
}

type RecordedFeatHpEffect = { featId?: string | null; flat?: number; multiplier?: number };

/** Resolve missing mechanics without replacing existing source-owned HP records. */
export function withMissingFeatHpEffects(
  effects: RecordedFeatHpEffect[],
  feats: Array<FeatEffectDetailLike & { id: string }>,
): RecordedFeatHpEffect[] {
  const resolved = [...effects];
  for (const feat of feats) {
    if (!resolved.some(effect => effect.featId === feat.id)) {
      resolved.push({ featId: feat.id, ...deriveFeatHitPointMaxParts([feat]) });
    }
  }
  return resolved;
}
