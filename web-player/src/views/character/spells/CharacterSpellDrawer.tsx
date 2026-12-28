import { useIsNarrow } from "@beholden/shared/ui/useIsNarrow";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { C } from "@/lib/theme";
import { Button } from "@/ui/Button";
import { IconButton } from "@/ui/IconButton";
import { ordinal } from "@beholden/shared/domain";
import type { FetchedSpellDetail } from "@/views/character/spells/CharacterSpellShared";
import { DMG_COLORS, DMG_EMOJI, getScaledSpellDamage } from "@/views/character/spells/CharacterSpellShared";

export function SpellDrawer({
  spell,
  sourceLabel,
  onClose,
  charLevel,
  maxSlotLevel,
  spellMod,
  removable,
  onRemove,
}: {
  spell: FetchedSpellDetail;
  sourceLabel?: string | null;
  onClose: () => void;
  charLevel?: number;
  maxSlotLevel?: number;
  spellMod?: number;
  /** True for spells you tracked yourself (via Add Spell), as opposed to ones granted by class/race/feat. */
  removable?: boolean;
  onRemove?: () => void;
}) {
  const translateUi = useUiTranslation("playerUi");
  const phone = useIsNarrow("(max-width: 760px)");
  const textArr = Array.isArray(spell.text) ? spell.text : [String(spell.text ?? "")];
  const isConc = Boolean(spell.concentration);
  const isRitual = Boolean(spell.ritual);
  const levelLabel = spell.level === 0 ? "Cantrip" : `${ordinal(spell.level ?? 0)} level spell`;
  const scaledDamage = getScaledSpellDamage(spell, charLevel ?? 1, maxSlotLevel ?? Math.max(1, spell.level ?? 1), spellMod);
  const dmgColor = scaledDamage ? (DMG_COLORS[scaledDamage.type] ?? C.text) : undefined;

  return (
    <>
      <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 200, background: "rgba(0,0,0,0.45)" }} />
      <div style={{
        position: "fixed", top: 0, right: 0, bottom: 0, zIndex: 201,
        width: "min(420px, 92vw)",
        ...(phone ? { maxHeight: "100dvh", overflowWrap: "anywhere", paddingBottom: "env(safe-area-inset-bottom, 0px)" } : {}),
        background: C.chrome,
        borderLeft: `1px solid ${C.panelBorder}`,
        boxShadow: "-12px 0 40px rgba(0,0,0,0.5)",
        display: "flex", flexDirection: "column",
        overflowY: "auto",
      }}>
        <div style={{
          padding: "20px 20px 16px",
          borderBottom: "1px solid rgba(255,255,255,0.08)",
          position: "sticky", top: 0,
          background: C.chrome, zIndex: 1,
        }}>
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <h2 style={{ margin: "0 0 4px", fontSize: "var(--fs-title)", fontWeight: 900, color: C.text, lineHeight: 1.2 }}>
                {spell.name}
              </h2>
              <div style={{ fontSize: "var(--fs-small)", color: C.muted, fontStyle: "italic" }}>
                {levelLabel}{spell.school ? ` - ${spell.school}` : ""}
                {isRitual && <span style={{ marginLeft: 6, color: C.colorRitual, fontStyle: "normal", fontWeight: 700 }}>{translateUi("ritual")}</span>}
                {isConc && <span style={{ marginLeft: 6, color: C.colorRitual, fontStyle: "normal", fontWeight: 700 }}>{translateUi("concentration")}</span>}
              </div>
            </div>
            <IconButton onClick={onClose}>x</IconButton>
          </div>
        </div>

        <div style={{
          display: "grid", gridTemplateColumns: phone ? "minmax(0,1fr)" : "repeat(3, 1fr)",
          gap: 1, background: "rgba(255,255,255,0.05)",
          borderBottom: "1px solid rgba(255,255,255,0.08)",
        }}>
          {[
            { label: translateUi("Casting Time"), value: spell.time ?? "-" },
            { label: translateUi("Range"), value: (spell.range ?? "-").replace(/ feet?/i, " ft.") },
            { label: translateUi("Duration"), value: spell.duration ?? "-" },
          ].map(({ label, value }) => (
            <div key={label} style={{ padding: "10px 12px", background: C.chrome, textAlign: "center" }}>
              <div style={{ fontSize: "var(--fs-tiny)", fontWeight: 800, color: C.muted, textTransform: "uppercase", letterSpacing: "0.07em", marginBottom: 3 }}>{label}</div>
              <div style={{ fontSize: "var(--fs-small)", fontWeight: 700, color: C.text }}>{value}</div>
            </div>
          ))}
        </div>

        <div style={{ padding: "12px 20px", display: "flex", alignItems: "center", gap: 10, borderBottom: "1px solid rgba(255,255,255,0.06)", flexWrap: "wrap" }}>
          {spell.components && (
            <span style={{ fontSize: "var(--fs-small)", color: C.muted }}>{spell.components}</span>
          )}
          {scaledDamage && (
            <div style={{
              marginLeft: "auto", padding: "4px 10px", borderRadius: 6,
              border: `1px solid ${dmgColor}55`, background: `${dmgColor}15`,
              display: "flex", alignItems: "center", gap: 5,
            }}>
              <span style={{ fontWeight: 800, fontSize: "var(--fs-medium)", color: C.text }}>{scaledDamage.dice}</span>
              <span style={{ fontSize: "var(--fs-subtitle)" }}>{scaledDamage.types.map((type) => DMG_EMOJI[type] ?? "*").join(" ")}</span>
              <span style={{ fontSize: "var(--fs-small)", color: dmgColor, fontWeight: 700, textTransform: "capitalize" }}>{scaledDamage.types.join(" / ")}</span>
            </div>
          )}
        </div>

        <div style={{ padding: "16px 20px 32px", display: "flex", flexDirection: "column", gap: 10 }}>
          {textArr.filter(Boolean).map((para, i) => (
            <p key={i} style={{ margin: 0, fontSize: "var(--fs-subtitle)", color: "rgba(200,210,230,0.85)", lineHeight: 1.65 }}>
              {para}
            </p>
          ))}
          {spell.classes && (
            <p style={{ margin: "8px 0 0", fontSize: "var(--fs-small)", color: C.muted, fontStyle: "italic" }}>
              {translateUi("Classes:")} {spell.classes}
            </p>
          )}
          {spell.source && (
            <p style={{ margin: "8px 0 0", fontSize: "var(--fs-small)", color: C.muted }}>
              {translateUi("Source:")} {spell.source} {translateUi("· Ruleset:")} {spell.ruleset ?? "Unknown"}
            </p>
          )}
          {sourceLabel && sourceLabel !== spell.source ? (
            <p style={{ margin: 0, fontSize: "var(--fs-small)", color: C.muted }}>{translateUi("Granted by:")} {sourceLabel}</p>
          ) : null}
          {removable && onRemove ? (
            <Button
              type="button"
              variant="danger"
              onClick={onRemove}
              style={{ marginTop: 10, alignSelf: "flex-start", padding: "8px 12px", borderRadius: "var(--radius-ctrl)", fontSize: "var(--fs-small)" }}
            >
              {translateUi("Remove from spell list")}
            </Button>
          ) : null}
        </div>
      </div>
    </>
  );
}
