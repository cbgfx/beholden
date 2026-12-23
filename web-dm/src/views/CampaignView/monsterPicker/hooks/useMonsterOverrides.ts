import * as React from "react";
import { api } from "@/services/api";
import { splitLeadingNumberAndDetail } from "@/lib/parse/statDetails";
import { monsterPath, monsterRowPath } from "@beholden/shared/domain/compendium/monsterPath";
import type { AddMonsterOptions } from "@/domain/types/domain";
import type { MonsterDetail } from "@/domain/types/compendium";
import type { AttackOverridesByMonsterId, CompendiumMonsterRow } from "@/views/CampaignView/monsterPicker/types";
import { formatAcString, formatHpString } from "@/views/CampaignView/monsterPicker/utils/monsterFormat";

type MonsterOverrideDraft = {
  qty?: number;
  label?: string;
  ac?: string;
  acDetail?: string;
  hp?: string;
  hpDetail?: string;
  friendly?: boolean;
  attackOverrides?: AttackOverridesByMonsterId[string];
};

function initializeDraft(draft: MonsterOverrideDraft, monster: MonsterDetail): MonsterOverrideDraft {
  const ac = splitLeadingNumberAndDetail(formatAcString(monster));
  const hp = splitLeadingNumberAndDetail(formatHpString(monster));
  return {
    ...draft,
    qty: draft.qty ?? 1,
    label: draft.label ?? "",
    ac: draft.ac || ac.numText,
    acDetail: draft.acDetail || ac.detail,
    hp: draft.hp || hp.numText,
    hpDetail: draft.hpDetail || hp.detail,
    friendly: draft.friendly ?? false,
  };
}

export function useMonsterOverrides(args: {
  isOpen: boolean;
  selectedMonsterPath: string | null;
  rows: CompendiumMonsterRow[];
  onAddMonster: (monsterId: string, qty: number, options?: AddMonsterOptions) => void;
}) {
  const { isOpen, selectedMonsterPath, rows, onAddMonster } = args;
  const [monster, setMonster] = React.useState<MonsterDetail | null>(null);
  const cache = React.useRef<Record<string, MonsterDetail>>({});
  const [drafts, setDrafts] = React.useState<Record<string, MonsterOverrideDraft>>({});
  const patchDraft = React.useCallback((id: string, patch: Partial<MonsterOverrideDraft>) => {
    setDrafts((previous) => ({ ...previous, [id]: { ...previous[id], ...patch } }));
  }, []);

  const hydrateMonster = React.useCallback(async (path: string) => {
    const cached = cache.current[path];
    const detail = cached ?? await api<MonsterDetail>(path);
    cache.current[path] = detail;
    setDrafts((previous) => ({
      ...previous,
      [path]: initializeDraft(previous[path] ?? {}, detail),
    }));
    return detail;
  }, []);

  React.useEffect(() => {
    if (!isOpen || !selectedMonsterPath) return;
    const row = rows.find((entry) => monsterRowPath(entry) === selectedMonsterPath);
    if (!row) return;
    setDrafts((previous) => {
      const current = previous[selectedMonsterPath] ?? {};
      if (current.label) return previous;
      return { ...previous, [selectedMonsterPath]: { ...current, label: row.name } };
    });
  }, [isOpen, rows, selectedMonsterPath]);

  React.useEffect(() => {
    let cancelled = false;
    if (!isOpen || !selectedMonsterPath) {
      setMonster(null);
      return;
    }
    hydrateMonster(selectedMonsterPath)
      .then((detail) => { if (!cancelled) setMonster(detail); })
      .catch(() => { if (!cancelled) setMonster(null); });
    return () => { cancelled = true; };
  }, [hydrateMonster, isOpen, selectedMonsterPath]);

  const onChangeAttack = React.useCallback((
    actionName: string,
    patch: { toHit?: number; damage?: string; damageType?: string },
  ) => {
    if (!selectedMonsterPath) return;
    setDrafts((previous) => {
      const draft = previous[selectedMonsterPath] ?? {};
      const attacks = draft.attackOverrides ?? {};
      return {
        ...previous,
        [selectedMonsterPath]: {
          ...draft,
          attackOverrides: {
            ...attacks,
            [actionName]: { ...(attacks[actionName] ?? {}), ...patch },
          },
        },
      };
    });
  }, [selectedMonsterPath]);

  const projectedDrafts = React.useMemo(() => {
    const qtyById: Record<string, number> = {};
    const labelById: Record<string, string> = {};
    const acById: Record<string, string> = {};
    const acDetailById: Record<string, string> = {};
    const hpById: Record<string, string> = {};
    const hpDetailById: Record<string, string> = {};
    const friendlyById: Record<string, boolean> = {};
    const attackOverridesById: AttackOverridesByMonsterId = {};
    for (const [id, draft] of Object.entries(drafts)) {
      if (draft.qty != null) qtyById[id] = draft.qty;
      if (draft.label != null) labelById[id] = draft.label;
      if (draft.ac != null) acById[id] = draft.ac;
      if (draft.acDetail != null) acDetailById[id] = draft.acDetail;
      if (draft.hp != null) hpById[id] = draft.hp;
      if (draft.hpDetail != null) hpDetailById[id] = draft.hpDetail;
      if (draft.friendly != null) friendlyById[id] = draft.friendly;
      if (draft.attackOverrides != null) attackOverridesById[id] = draft.attackOverrides;
    }
    return { qtyById, labelById, acById, acDetailById, hpById, hpDetailById, friendlyById, attackOverridesById };
  }, [drafts]);

  const handleAddMonster = React.useCallback(async (
    monsterId: string,
    qty: number,
    options?: AddMonsterOptions,
  ) => {
    try {
      const path = monsterPath(monsterId, options?.ruleset);
      let draft = drafts[path] ?? {};
      if (draft.ac == null || draft.hp == null) {
        const detail = await hydrateMonster(path);
        draft = initializeDraft(draft, detail);
      }
      await Promise.resolve(onAddMonster(monsterId, qty, {
        ruleset: options?.ruleset,
        friendly: options?.friendly ?? (draft.friendly ?? false),
        labelBase: (draft.label ?? "").trim() || undefined,
        ac: Number.isFinite(Number(options?.ac ?? draft.ac)) ? Number(options?.ac ?? draft.ac) : undefined,
        acDetails: (options?.acDetails ?? (draft.acDetail ?? "").trim()) || undefined,
        hpMax: Number.isFinite(Number(options?.hpMax ?? draft.hp)) ? Number(options?.hpMax ?? draft.hp) : undefined,
        hpDetails: (options?.hpDetails ?? (draft.hpDetail ?? "").trim()) || undefined,
        attackOverrides: options?.attackOverrides ?? draft.attackOverrides,
      }));
    } catch (error) {
      alert(error instanceof Error ? error.message : String(error));
    }
  }, [drafts, hydrateMonster, onAddMonster]);

  const selectedDraft = selectedMonsterPath ? drafts[selectedMonsterPath] : undefined;
  return {
    monster,
    ...projectedDrafts,
    setQtyForId: (id: string, qty: number) => patchDraft(id, { qty }),
    setLabelForId: (id: string, label: string) => patchDraft(id, { label }),
    setAcForId: (id: string, ac: string, acDetail: string) => patchDraft(id, { ac, acDetail }),
    setHpForId: (id: string, hp: string, hpDetail: string) => patchDraft(id, { hp, hpDetail }),
    setFriendlyForId: (id: string, friendly: boolean) => patchDraft(id, { friendly }),
    onChangeAttack,
    selectedLabel: selectedDraft?.label ?? "",
    selectedAc: selectedDraft?.ac ?? "",
    selectedAcDetail: selectedDraft?.acDetail ?? "",
    selectedHp: selectedDraft?.hp ?? "",
    selectedHpDetail: selectedDraft?.hpDetail ?? "",
    selectedFriendly: selectedDraft?.friendly ?? false,
    handleAddMonster,
  };
}
