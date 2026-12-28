import { applyCreatureOwnerStats, scaledCompanionStats, scaledCompanionStatblock, type CreatureOwnerStats } from "./CharacterCreatureStats";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { useEffect, useMemo, useState } from "react";
import { C } from "@/lib/theme";
import { CharacterCreatureDrawer } from "@/views/character/creatures/CharacterCreatureDrawer";
import { CharacterCreaturePickerModal } from "@/views/character/creatures/CharacterCreaturePickerModal";
import { useCompendiumMonster } from "@/views/character/creatures/CharacterCompendiumMonsterHooks";
import { creatureAcPill, creatureHpPill, formatCreatureMonsterSource } from "@/views/character/creatures/CharacterCreaturesHelpers";
import { CollapsiblePanel, PanelHeaderAddButton } from "@/views/character/CharacterViewParts";
import { PANEL_IDS } from "@/views/character/layout/panelRegistry";
import type { CharacterCreature, CharacterData } from "@/views/character/CharacterSheetTypes";
import { IconButton } from "@/ui/IconButton";

export function CharacterCreaturesPanel(props: {
  charData: CharacterData | null;
  /** The character's edition, for creatures added before theirs was recorded. */
  ruleset?: "5e" | "5.5e" | undefined;
  ownerStats: CreatureOwnerStats;
  accentColor: string;
  onSave: (data: CharacterData) => Promise<unknown>;
}) {
  const translateUi = useUiTranslation("playerUi");
  const [storedCreatures, setCreatures] = useState<CharacterCreature[]>(() => props.charData?.creatures ?? []);
  const creatures = useMemo(
    () => storedCreatures.map((creature) => applyCreatureOwnerStats(creature, props.ownerStats)),
    [storedCreatures, props.ownerStats],
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [selectedCreatureId, setSelectedCreatureId] = useState<string | null>(null);

  useEffect(() => {
    setCreatures(props.charData?.creatures ?? []);
  }, [props.charData?.creatures]);

  useEffect(() => {
    if (!selectedCreatureId) return;
    if (!creatures.some((creature) => creature.id === selectedCreatureId)) {
      setSelectedCreatureId(null);
    }
  }, [creatures, selectedCreatureId]);

  const selectedCreature = useMemo(
    () => creatures.find((creature) => creature.id === selectedCreatureId) ?? null,
    [creatures, selectedCreatureId]
  );

  const selectedMonsterState = useCompendiumMonster(
    selectedCreature?.monsterId,
    selectedCreature?.monsterRuleset ?? props.ruleset,
    "Failed to load creature details.",
  );

  async function persist(nextCreatures: CharacterCreature[]) {
    setCreatures(nextCreatures);
    await props.onSave({ creatures: nextCreatures });
  }

  function adjustCreatureHp(creatureId: string, delta: number) {
    const nextCreatures = creatures.map((creature) => {
      if (creature.id !== creatureId) return creature;
      return {
        ...creature,
        hpCurrent: Math.max(0, Math.min(creature.hpMax, creature.hpCurrent + delta)),
      };
    });
    void persist(nextCreatures);
  }

  const orderedCreatures = useMemo(
    () => [...creatures].sort((a, b) => a.name.localeCompare(b.name)),
    [creatures]
  );

  return (
    <>
      <CollapsiblePanel
        title={<>{translateUi("Creatures (")}{creatures.length})</>}
        color={props.accentColor}
        storageKey={PANEL_IDS.creatures}
        summary={orderedCreatures.length > 0 ? orderedCreatures.map((creature) => creature.name).join(", ") : "None"}
        actions={
          <PanelHeaderAddButton color={props.accentColor} onClick={() => setPickerOpen(true)} title={translateUi("Add creature")} />
        }
      >
        {orderedCreatures.length === 0 ? (
          <div style={{ color: C.muted, fontSize: "var(--fs-small)", lineHeight: 1.6 }}>
            {translateUi("No creatures yet. Add companions, familiars, summons, pact creatures, ranger pets, or any other party creature from the compendium.")}
          </div>
        ) : (
          <div style={{ display: "grid", gap: 8 }}>
            {orderedCreatures.map((creature) => {
              const sourceLabel = formatCreatureMonsterSource(creature.monsterId);
              return (
                <div
                  key={creature.id}
                  className="character-hover-row"
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedCreatureId(creature.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedCreatureId(creature.id);
                    }
                  }}
                  style={{
                    width: "100%",
                    textAlign: "left",
                    border: `1px solid ${C.panelBorder}`,
                    background: C.panelBg,
                    borderRadius: "var(--radius-panel)",
                    padding: "12px 14px",
                    display: "grid",
                    gap: 8,
                    cursor: "pointer",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 900, fontSize: "var(--fs-medium)", color: C.text }}>
                        {creature.name}
                      </div>
                      <div style={{ color: C.muted, fontSize: "var(--fs-small)" }}>
                        {[creature.label?.trim() || null, sourceLabel, creature.friendly ? "Friendly" : "Neutral/Hostile"].filter(Boolean).join(" • ")}
                      </div>
                    </div>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <IconButton
                        size="sm"
                        variant="ghost"
                        onClick={(e) => {
                          e.stopPropagation();
                          adjustCreatureHp(creature.id, -1);
                        }}
                        title={translateUi("Take 1 damage")}
                      >
                        -
                      </IconButton>
                      <IconButton
                        size="sm"
                        variant="ghost"
                        onClick={(e) => {
                          e.stopPropagation();
                          adjustCreatureHp(creature.id, 1);
                        }}
                        title={translateUi("Heal 1 HP")}
                      >
                        +
                      </IconButton>
                    </div>
                    <span style={creatureHpPill(creature.hpCurrent, creature.hpMax)}>
                      {translateUi("HP")} {creature.hpCurrent}/{creature.hpMax}
                    </span>
                    <span style={creatureAcPill(props.accentColor)}>
                      {translateUi("AC")} {creature.ac}
                    </span>
                  </div>
                  {creature.notes?.trim() ? (
                    <div style={{ color: C.muted, fontSize: "var(--fs-small)", lineHeight: 1.45 }}>
                      {creature.notes.trim()}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </CollapsiblePanel>

      <CharacterCreaturePickerModal
        isOpen={pickerOpen}
        ownerStats={props.ownerStats}
        accentColor={props.accentColor}
        onClose={() => setPickerOpen(false)}
        onAdd={(creature) => {
          const nextCreatures = [...creatures, creature];
          void persist(nextCreatures);
          setPickerOpen(false);
          setSelectedCreatureId(creature.id);
        }}
      />

      <CharacterCreatureDrawer
        creature={selectedCreature}
        calculatedStats={scaledCompanionStats(selectedCreature?.monsterId, props.ownerStats)}
        monster={scaledCompanionStatblock(selectedMonsterState.monster, selectedCreature?.monsterId, props.ownerStats)}
        busy={selectedMonsterState.busy}
        error={selectedMonsterState.error}
        accentColor={props.accentColor}
        onClose={() => setSelectedCreatureId(null)}
        onSave={async (nextCreature) => {
          const nextCreatures = creatures.map((creature) => creature.id === nextCreature.id ? nextCreature : creature);
          await persist(nextCreatures);
        }}
        onDelete={(creatureId) => {
          const nextCreatures = creatures.filter((creature) => creature.id !== creatureId);
          void persist(nextCreatures);
          setSelectedCreatureId(null);
        }}
      />
    </>
  );
}
