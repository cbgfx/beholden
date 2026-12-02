import { useUiMessages, useUiTranslation } from "../../i18n/useUiTranslation";
import { Button, Input, theme, togglePillStyle } from "./ItemEditorHost";
import { SpellChoiceMenu } from "./SpellFormControls";
import { AMMO_FAMILIES, ITEM_MODIFIER_TARGETS, WEAPON_MASTERIES, type ItemFormData } from "./ItemFormModel";
import { ItemColumn, ItemEmpty, ItemField, ItemPills, itemChoices, itemRemoveStyle, itemSectionStyle, itemSectionTitle, type ItemFormSetter } from "./ItemFormCommon";

const modifierTargetOptions = [{ value: "", label: "None" }, ...ITEM_MODIFIER_TARGETS.map((value) => ({
  value,
  label: value.split("_").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" "),
}))];
const weaponProperties = [
  ["A", "Ammunition"], ["BF", "Burst Fire"], ["F", "Finesse"], ["H", "Heavy"],
  ["L", "Light"], ["LD", "Loading"], ["M", "Martial"], ["R", "Reach"],
  ["RC", "Reload"], ["S", "Special"], ["T", "Thrown"], ["V", "Versatile"], ["2H", "Two-Handed"],
] as const;

export function ItemMechanicsView({ form, set }: { form: ItemFormData; set: ItemFormSetter }) {
  const translateUi = useUiTranslation("sharedUi");
  const hasSpecific = form.isWeapon || form.isArmor;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,360px),1fr))", gap: 12, alignItems: "start" }}>
      <ItemColumn>
        {form.isWeapon ? <WeaponSection form={form} set={set} /> : null}
        {form.isArmor ? <ArmorSection form={form} set={set} /> : null}
        {!hasSpecific ? (
          <section style={itemSectionStyle}>
            <h3 style={itemSectionTitle}>{translateUi("Type-specific mechanics")}</h3>
            <ItemEmpty>{translateUi("This item has no weapon or armor mechanics enabled. You can enable them from Basics.")}</ItemEmpty>
          </section>
        ) : null}
        <UsesSection form={form} set={set} />
      </ItemColumn>
      <ItemColumn>
        <ModifiersSection form={form} set={set} />
        <RollsSection form={form} set={set} />
      </ItemColumn>
    </div>
  );
}

function WeaponSection({ form, set }: { form: ItemFormData; set: ItemFormSetter }) {
  const translateMessage = useUiMessages("sharedUi");
  const translateUi = useUiTranslation("sharedUi");
  const selected = form.properties.split(",").map((value) => value.trim()).filter(Boolean);
  const toggleProperty = (code: string) => set("properties", (selected.includes(code) ? selected.filter((value) => value !== code) : [...selected, code]).join(", "));
  return (
    <section style={itemSectionStyle}>
      <h3 style={itemSectionTitle}>{translateUi("Weapon")}</h3>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,140px),1fr))", gap: 10 }}>
        <ItemField label={translateUi("Base weapon / proficiency")}>
          <Input value={form.proficiency} onChange={(e) => set("proficiency", e.target.value)} placeholder={translateUi("martial, longsword")} />
        </ItemField>
        <ItemField label={translateUi("Damage")}>
          <Input value={form.damage} onChange={(e) => set("damage", e.target.value)} placeholder="1d8" />
        </ItemField>
        <ItemField label={translateUi("Versatile damage (two-handed)")}>
          <Input value={form.twoHandedDamage} onChange={(e) => set("twoHandedDamage", e.target.value)} placeholder={translateUi("Optional, e.g. 1d10")} />
        </ItemField>
        <ItemField label={translateUi("Damage type")}>
          <Input value={form.damageType} onChange={(e) => set("damageType", e.target.value)} placeholder={translateUi("Slashing")} />
        </ItemField>
        <ItemField label={translateUi("Range")}>
          <Input value={form.range} onChange={(e) => set("range", e.target.value)} placeholder="20/60" />
        </ItemField>
        <ItemField label={translateUi("Mastery")}>
          <SpellChoiceMenu
            ariaLabel={translateMessage("Weapon mastery")}
            value={form.mastery}
            onChange={(value) => set("mastery", value)}
            options={itemChoices(WEAPON_MASTERIES)}
          />
        </ItemField>
        <ItemField label={translateUi("Ammunition family")}>
          <SpellChoiceMenu
            ariaLabel={translateMessage("Weapon ammunition")}
            value={form.weaponAmmo}
            onChange={(value) => set("weaponAmmo", value)}
            options={itemChoices(AMMO_FAMILIES)}
          />
        </ItemField>
      </div>
      <div style={{ color: theme.colors.muted, fontSize: "var(--fs-tiny)", marginTop: 8 }}>
        {translateUi("Leave versatile damage blank when the weapon has no alternate two-handed damage die.")}
      </div>
      <div style={{ color: theme.colors.muted, fontSize: "var(--fs-small)", fontWeight: 700, marginTop: 12 }}>{translateUi("Properties")}</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
        {weaponProperties.map(([code, label]) => (
          <button key={code} type="button" style={togglePillStyle(selected.includes(code))} onClick={() => toggleProperty(code)}>
            {translateUi(label)}
          </button>
        ))}
      </div>
    </section>
  );
}
function ArmorSection({ form, set }: { form: ItemFormData; set: ItemFormSetter }) {
  const translateUi = useUiTranslation("sharedUi");
  const shield = form.type === "Shield";
  return (
    <section style={itemSectionStyle}>
      <h3 style={itemSectionTitle}>{translateUi("Armor")}</h3>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,140px),1fr))", gap: 10 }}>
        <ItemField label={shield ? translateUi("AC bonus") : translateUi("Armor AC")}>
          <Input type="number" min={0} value={form.armorAc} onChange={(e) => set("armorAc", e.target.value)} placeholder={shield ? "2" : "11"} />
        </ItemField>
        <ItemField label={translateUi("Strength requirement")}>
          <Input type="number" min={0} value={form.armorStrength} onChange={(e) => set("armorStrength", e.target.value)} />
        </ItemField>
      </div>
      <div style={{ color: theme.colors.muted, fontSize: "var(--fs-tiny)", marginTop: 8 }}>
        {shield
          ? translateUi("The amount this shield adds to AC.")
          : translateUi("The AC printed for this armor: for example, Leather Armor is 11 and Chain Mail is 16. Put a magical +1 in Passive Modifiers instead.")}
      </div>
      <ItemPills
        items={[
          { label: translateUi("Stealth disadvantage"), active: form.stealthDisadvantage, toggle: () => set("stealthDisadvantage", !form.stealthDisadvantage) },
        ]}
      />
    </section>
  );
}
function UsesSection({ form, set }: { form: ItemFormData; set: ItemFormSetter }) {
  const translateUi = useUiTranslation("sharedUi");
  return (
    <section style={itemSectionStyle}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h3 style={itemSectionTitle}>{translateUi("Charges and uses")}</h3>
        <ItemPills items={[{ label: translateUi("Has uses"), active: form.usesEnabled, toggle: () => set("usesEnabled", !form.usesEnabled) }]} />
      </div>
      {form.usesEnabled ? (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,140px),1fr))", gap: 10 }}>
            <ItemField label={translateUi("Maximum")}>
              <Input value={form.usesMax} onChange={(e) => set("usesMax", e.target.value)} placeholder={translateUi("10 or 1d6+1")} />
            </ItemField>
            <ItemField label={translateUi("Long-rest recovery")}>
              <Input value={form.usesRecover} onChange={(e) => set("usesRecover", e.target.value)} placeholder={translateUi("1d6+4; blank restores all")} />
            </ItemField>
          </div>
          <div style={{ color: theme.colors.muted, fontSize: "var(--fs-tiny)", marginTop: 8 }}>
            {translateUi("Automatically rolled and applied when the character completes a Long Rest. Leave blank to restore all charges.")}
          </div>
        </>
      ) : (
        <ItemEmpty>{translateUi("No charge pool.")}</ItemEmpty>
      )}
    </section>
  );
}
function ModifiersSection({ form, set }: { form: ItemFormData; set: ItemFormSetter }) {
  const translateMessage = useUiMessages("sharedUi");
  const translateUi = useUiTranslation("sharedUi");
  const update = (index: number, patch: Partial<ItemFormData["modifiers"][number]>) =>
    set("modifiers", form.modifiers.map((entry, i) => i === index ? { ...entry, ...patch } : entry));
  return (
    <section style={itemSectionStyle}>
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <div>
          <h3 style={itemSectionTitle}>{translateUi("Passive modifiers")}</h3>
          <div style={{ color: theme.colors.muted, fontSize: "var(--fs-tiny)", margin: "-5px 0 9px" }}>
            {translateUi("Signed bonuses or penalties applied while active. Scope weapon names or equipment requirements when the rule is conditional.")}
          </div>
        </div>
        <Button type="button" variant="ghost" onClick={() => set("modifiers", [...form.modifiers, { target: "ac", amount: "1", weaponNames: "" }])}>
          {translateUi("+ Modifier")}
        </Button>
      </div>
      {form.modifiers.map((row, index) => (
        <div
          key={index}
          style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,140px),1fr))", gap: 6, marginBottom: 6, alignItems: "center" }}
        >
          <SpellChoiceMenu
            ariaLabel={translateMessage("Modifier target")}
            value={row.target}
            onChange={(target) => update(index, { target })}
            options={modifierTargetOptions.map((option) => ({ ...option, label: translateUi(option.label) }))}
          />
          <Input
            aria-label={translateUi("Modifier amount")}
            title={translateUi("Signed bonus or penalty")}
            type="number"
            value={row.amount}
            onChange={(e) => update(index, { amount: e.target.value })}
            placeholder="+1"
          />
          <Input
            aria-label={translateUi("Applicable weapon names")}
            value={row.weaponNames ?? ""}
            onChange={(e) => update(index, { weaponNames: e.target.value })}
            placeholder={translateUi("All, or Longbow, Shortbow")}
          />
          <label style={{ color: theme.colors.muted, fontSize: "var(--fs-tiny)", whiteSpace: "nowrap" }}>
            <input type="checkbox" checked={row.requiresNoArmor === true} onChange={(e) => update(index, { requiresNoArmor: e.target.checked })} />{" "}
            {translateUi("No armor")}
          </label>
          <label style={{ color: theme.colors.muted, fontSize: "var(--fs-tiny)", whiteSpace: "nowrap" }}>
            <input type="checkbox" checked={row.requiresNoShield === true} onChange={(e) => update(index, { requiresNoShield: e.target.checked })} />{" "}
            {translateUi("No Shield")}
          </label>
          <button
            type="button"
            style={itemRemoveStyle}
            onClick={() =>
              set(
                "modifiers",
                form.modifiers.filter((_, i) => i !== index),
              )
            }
          >
            ×
          </button>
        </div>
      ))}
      {!form.modifiers.length ? <ItemEmpty>{translateUi("No passive modifiers.")}</ItemEmpty> : null}
    </section>
  );
}
function RollsSection({ form, set }: { form: ItemFormData; set: ItemFormSetter }) {
  const translateUi = useUiTranslation("sharedUi");
  return (
    <section style={itemSectionStyle}>
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <h3 style={itemSectionTitle}>{translateUi("Rolls")}</h3>
        <Button type="button" variant="ghost" onClick={() => set("rolls", [...form.rolls, { formula: "", description: "" }])}>
          {translateUi("+ Roll")}
        </Button>
      </div>
      {form.rolls.map((row, index) => (
        <div key={index} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,140px),1fr))", gap: 6, marginBottom: 6 }}>
          <Input
            value={row.formula}
            onChange={(e) =>
              set(
                "rolls",
                form.rolls.map((entry, i) => (i === index ? { ...entry, formula: e.target.value } : entry)),
              )
            }
            placeholder="1d6+1"
          />
          <Input
            value={row.description}
            onChange={(e) =>
              set(
                "rolls",
                form.rolls.map((entry, i) => (i === index ? { ...entry, description: e.target.value } : entry)),
              )
            }
            placeholder={translateUi("Description")}
          />
          <button
            type="button"
            style={itemRemoveStyle}
            onClick={() =>
              set(
                "rolls",
                form.rolls.filter((_, i) => i !== index),
              )
            }
          >
            ×
          </button>
        </div>
      ))}
      {!form.rolls.length ? <ItemEmpty>{translateUi("No structured rolls.")}</ItemEmpty> : null}
      <div style={{ color: theme.colors.muted, fontSize: "var(--fs-tiny)", marginTop: 6 }}>
        {translateUi("Rolls describe item dice such as healing, damage, or recharge.")}
      </div>
    </section>
  );
}
