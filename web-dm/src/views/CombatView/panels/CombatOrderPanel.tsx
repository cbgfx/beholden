import * as React from "react";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import type { EncounterActor } from "@/domain/types/domain";
import { theme } from "@/theme/theme";
import { Panel } from "@/ui/Panel";
import { IconButton } from "@/ui/IconButton";
import { IconInitiative, IconPlus, IconMonster } from "@/icons";

import { useCombatOrderModel } from "@/views/CombatView/panels/CombatOrderPanel/hooks/useCombatOrderModel";
import { CombatOrderRow } from "@/views/CombatView/panels/CombatOrderPanel/components/CombatOrderRow";

export function CombatOrderPanel(props: {
  combatants: EncounterActor[];
  onAddMonsters?: () => void;
  onRemoveCombatant?: (id: string) => void;
  removingId?: string | null;
  playersById: Record<
    string,
    {
      playerName: string;
      characterName: string;
      class: string;
      species: string;
      level: number;
      ac: number;
      hpMax: number;
      hpCurrent: number;
      deathSaves?: { success: number; fail: number };
      imageUrl?: string | null;
    }
  >;
  monsterCrById: Record<string, number | null | undefined>;
  activeId: string | null;
  targetId: string | null;
  onSelectTarget: (id: string) => void;
  onSetInitiative: (id: string, initiative: number) => void;
  onToggleReaction: (id: string) => void;
  bulkMode?: boolean;
  bulkSelectedIds?: Set<string>;
  onToggleBulkSelect?: (id: string) => void;
}) {
  const translateUi = useUiTranslation("dmUi");
  const panelTitleColor = "var(--campaign-accent, #a78bfa)";
  const targetAccent = theme.colors.accentPrimary;
  const model = useCombatOrderModel({ combatants: props.combatants, activeId: props.activeId });
  const [editingOrder, setEditingOrder] = React.useState<{ upcoming: string[]; wrapped: string[] } | null>(null);
  const byId = new Map(props.combatants.map((c) => [c.id, c]));
  const resolve = (ids: string[]) => ids.flatMap((id) => { const c = byId.get(id); return c ? [c] : []; });
  const upcoming = editingOrder ? [...resolve(editingOrder.upcoming), ...props.combatants.filter((c) => !editingOrder.upcoming.includes(c.id) && !editingOrder.wrapped.includes(c.id))] : model.upcoming;
  const wrapped = editingOrder ? resolve(editingOrder.wrapped) : model.wrapped;

  return (
    <Panel
      storageKey="combat-order"
      actions={props.onAddMonsters && <IconButton
            size="sm"
            title={translateUi("Add monsters")}
            aria-label={translateUi("Add monsters")}
            onClick={(event) => { event.stopPropagation(); props.onAddMonsters?.(); }}
            style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
          >
            <IconPlus size={16} />
            <IconMonster size={18} />
          </IconButton>}

      title={
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <IconInitiative size={18} title={translateUi("Initiative")} />
          <span style={{ fontSize: "var(--fs-title)", color: panelTitleColor, fontWeight: 900 }}>{translateUi("INITIATIVE")}</span>

        </div>
      }
    >
      <style>
        {`@keyframes beholdenTargetPulse {
            0% { filter: drop-shadow(0 0 0 rgba(0,0,0,0)); }
            50% { filter: drop-shadow(0 0 8px ${targetAccent}40); }
            100% { filter: drop-shadow(0 0 0 rgba(0,0,0,0)); }
          }`}
      </style>

      <div
        data-initiative-list
        onFocusCapture={(event) => {
          if ((event.target as HTMLElement).matches("[data-initiative-input]")) {
            setEditingOrder((order) => order ?? { upcoming: model.upcoming.map((c) => c.id), wrapped: model.wrapped.map((c) => c.id) });
          }
        }}
        onBlurCapture={(event) => {
          const next = event.relatedTarget;
          if (!(next instanceof HTMLElement) || !next.matches("[data-initiative-input]") || !event.currentTarget.contains(next)) setEditingOrder(null);
        }}
        style={{ display: "flex", flexDirection: "column", gap: 12 }}
      >
        {upcoming.map((c) => (
          <CombatOrderRow
            key={c.id}
            section="upcoming"
            combatant={c}
            playersById={props.playersById}
            activeId={props.activeId}
            targetId={props.targetId}
            onRemoveCombatant={props.onRemoveCombatant}
            removingId={props.removingId}
            onSelectTarget={props.onSelectTarget}
            onSetInitiative={props.onSetInitiative}
            onToggleReaction={props.onToggleReaction}
            bulkMode={props.bulkMode}
            isBulkSelected={props.bulkSelectedIds?.has(c.id)}
            onToggleBulkSelect={props.onToggleBulkSelect}
          />
        ))}

        {wrapped.length ? (
          <div style={{ padding: "6px 2px 2px", color: panelTitleColor, fontSize: "var(--fs-title)", fontWeight: 900 }}>
            {translateUi("NEXT ROUND")}
          </div>
        ) : null}

        {wrapped.map((c) => (
          <CombatOrderRow
            key={c.id}
            section="wrapped"
            combatant={c}
            playersById={props.playersById}
            activeId={props.activeId}
            targetId={props.targetId}
            onRemoveCombatant={props.onRemoveCombatant}
            removingId={props.removingId}
            onSelectTarget={props.onSelectTarget}
            onSetInitiative={props.onSetInitiative}
            onToggleReaction={props.onToggleReaction}
            bulkMode={props.bulkMode}
            isBulkSelected={props.bulkSelectedIds?.has(c.id)}
            onToggleBulkSelect={props.onToggleBulkSelect}
          />
        ))}
      </div>
    </Panel>
  );
}
