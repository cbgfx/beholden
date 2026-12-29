import { C } from "@/lib/theme";
import { IconWeight } from "@/icons";
import { DraggableList } from "@/ui/DraggableList";
import { IconButton } from "@/ui/IconButton";
import { subLabelStyle } from "@/views/character/inventory/CharacterInventoryPanelHelpers";
import { ItemRow } from "@/views/character/inventory/CharacterInventoryPanelRows";
import type { InventoryContainer, InventoryItem } from "@/views/character/inventory/CharacterInventory";
import type { ParsedFeatureEffects } from "@/domain/character/featureEffects";
import type { ProficiencyMap } from "@/views/character/CharacterSheetTypes";
import { useUiTranslation } from "@beholden/shared/i18n";

const emptyContainerStyle = {
  padding: "8px 10px",
  border: `1px dashed ${C.panelBorder}`,
  borderRadius: "var(--radius-ctrl)",
  color: C.muted,
  fontSize: "var(--fs-small)",
  background: "rgba(255,255,255,0.02)",
};

interface InventoryContainerSectionProps {
  container: InventoryContainer;
  containerItems: InventoryItem[];
  isDefault: boolean;
  isCollapsed: boolean;
  accentColor: string;
  proficiencies?: ProficiencyMap;
  parsedFeatureEffects?: ParsedFeatureEffects[] | null;
  ruleset?: "5e" | "5.5e";
  expandedItemId: string | null;
  onToggleCollapsed: () => void;
  onNameChange: (name: string) => void;
  onRename: (name: string) => Promise<void>;
  onResetName: () => void;
  onToggleIgnoreWeight: () => Promise<void>;
  onRemove?: () => Promise<void>;
  onReorder: (ids: string[]) => void;
  onToggleExpandedItem: (id: string) => void;
  onCycleMain: (id: string) => Promise<void>;
  onToggleOffhand: (id: string) => Promise<void>;
  onToggleWorn: (id: string) => Promise<void>;
  onRemoveItem: (id: string) => Promise<void>;
  onQty: (id: string, delta: number) => Promise<void>;
  ammoItems?: InventoryItem[];
}

export function InventoryContainerSection({
  container,
  containerItems,
  isDefault,
  isCollapsed,
  accentColor,
  proficiencies,
  parsedFeatureEffects,
  ruleset,
  expandedItemId,
  onToggleCollapsed,
  onNameChange,
  onRename,
  onResetName,
  onToggleIgnoreWeight,
  onRemove,
  onReorder,
  onToggleExpandedItem,
  onCycleMain,
  onToggleOffhand,
  onToggleWorn,
  onRemoveItem,
  onQty,
  ammoItems,
}: InventoryContainerSectionProps) {
  const t = useUiTranslation("playerUi");
  return (
    <div className="inventory-section">
      <div
        onClick={(event) => {
          const target = event.target;
          if (target instanceof Element && target.closest("button, input, select, textarea, label, svg, path")) return;
          onToggleCollapsed();
        }}
        className="inventory-section-heading inventory-container-heading"
        style={subLabelStyle}
      >
        <div className="inventory-container-name">
          <button type="button" className="inventory-container-toggle" aria-label={container.name}
            aria-expanded={!isCollapsed} onClick={onToggleCollapsed}>
            <span aria-hidden style={{ transform: isCollapsed ? "rotate(-90deg)" : undefined }}>{"\u25bc"}</span>
          </button>
          <input
            className="inventory-container-input"
            aria-label={t("Container name")}
            value={container.name}
            onChange={(e) => onNameChange(e.target.value)}
            onBlur={(e) => { onRename(e.target.value).catch(() => onResetName()); }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.currentTarget.blur();
              }
              if (e.key === "Escape") {
                onResetName();
              }
            }}
          />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {!isDefault && (
            <>
              <IconButton
                size="sm"
                variant="ghost"
                onClick={() => { void onToggleIgnoreWeight(); }}
                title={container.ignoreWeight ? t("Weight ignored") : t("Ignore weight")}
              >
                <IconWeight size={13} />
              </IconButton>
              {onRemove && (
                <IconButton
                  size="sm"
                  variant="ghost"
                  onClick={() => { void onRemove(); }}
                  title={t("Remove container")}
                >
                  ×
                </IconButton>
              )}
            </>
          )}
        </div>
      </div>
      {!isCollapsed && (containerItems.length > 0 ? (
        <DraggableList
          items={containerItems.map((item) => ({ id: item.id }))}
          onReorder={onReorder}
          renderItem={(dragItem) => {
            const it = containerItems.find((item) => item.id === dragItem.id);
            if (!it) return null;
            return (
              <ItemRow
                item={it}
                accentColor={accentColor}
                proficiencies={proficiencies}
                parsedFeatureEffects={parsedFeatureEffects}
                ruleset={ruleset}
                expanded={expandedItemId === it.id}
                onToggleExpanded={onToggleExpandedItem}
                onCycleMain={onCycleMain}
                onToggleOffhand={onToggleOffhand}
                onToggleWorn={onToggleWorn}
                onRemove={onRemoveItem}
                onQty={onQty}
                ammoItems={ammoItems}
              />
            );
          }}
        />
      ) : (
        <div style={emptyContainerStyle}>{t("Empty.")}</div>
      ))}
    </div>
  );
}
