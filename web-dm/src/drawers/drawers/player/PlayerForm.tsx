import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { CharacterSheetPanel } from "@beholden/shared/views/statblock/StatSheet";
import { Input } from "@/ui/Input";
import { theme } from "@/theme/theme";
import { IconCamera } from "@/icons";
import { resolveAssetUrl } from "@/services/api";

export type PlayerFormState = {
  playerName: string;
  characterName: string;
  clazz: string;
  species: string;
  lvl: string;
  ac: string;
  speed: string;
  pStr: string;
  pDex: string;
  pCon: string;
  pInt: string;
  pWis: string;
  pCha: string;
  hpMax: string;
  hpCur: string;
};

export type PlayerFormHandlers = {
  setPlayerName: (v: string) => void;
  setCharacterName: (v: string) => void;
  setClazz: (v: string) => void;
  setSpecies: (v: string) => void;
  setLvl: (v: string) => void;
  setAc: (v: string) => void;
  setSpeed: (v: string) => void;
  setPStr: (v: string) => void;
  setPDex: (v: string) => void;
  setPCon: (v: string) => void;
  setPInt: (v: string) => void;
  setPWis: (v: string) => void;
  setPCha: (v: string) => void;
  setHpMax: (v: string) => void;
  setHpCur: (v: string) => void;
};

function digitsOnly(v: string) {
  return v.replace(/[^0-9]/g, "");
}

export function PlayerForm(props: {
  mode: "create" | "edit";
  state: PlayerFormState;
  handlers: PlayerFormHandlers;
  imageUrl?: string | null;
  playerNameLocked?: boolean;
  sheetLinked?: boolean;
  onImageClick?: () => void;
  onImageRemove?: () => void;
}) {
  const translateUi = useUiTranslation("dmUi");
  const s = props.state;
  const h = props.handlers;
  const imageUrl = resolveAssetUrl(props.imageUrl);

  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <div
          onClick={props.onImageClick}
          title={props.imageUrl ? translateUi("Change photo") : translateUi("Add photo")}
          style={{
            width: 72, height: 72, borderRadius: 8, flexShrink: 0,
            background: imageUrl ? "transparent" : theme.colors.inputBg,
            border: `1px solid ${theme.colors.panelBorder}`,
            overflow: "hidden", cursor: "pointer",
            display: "flex", alignItems: "center", justifyContent: "center",
          }}
        >
          {imageUrl
            ? <img src={imageUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            : <IconCamera size={22} style={{ opacity: 0.35 }} />}
        </div>
        <div style={{ display: "grid", gap: 6, minWidth: 0 }}>
          {props.sheetLinked && (
            <div>
              <strong style={{ fontSize: "var(--fs-large)", overflowWrap: "anywhere" }}>{s.characterName}</strong>
              <div style={{ color: theme.colors.muted, fontSize: "var(--fs-small)" }}>
                {[s.species, s.clazz, `${translateUi("Level")} ${s.lvl}`].filter(Boolean).join(" · ")}
                {s.playerName && ` · ${s.playerName}`}
              </div>
            </div>
          )}
          <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 12px" }}>
            <button
              type="button" onClick={props.onImageClick}
              style={{ background: "none", border: "none", cursor: "pointer", color: theme.colors.text, fontSize: "var(--fs-medium)", textAlign: "left", padding: 0 }}
            >
              {imageUrl ? translateUi("Change photo") : translateUi("Add photo")}
            </button>
            {imageUrl && (
              <button
                type="button" onClick={props.onImageRemove}
                style={{ background: "none", border: "none", cursor: "pointer", color: theme.colors.muted, fontSize: "var(--fs-medium)", textAlign: "left", padding: 0 }}
              >
                {translateUi("Remove")}
              </button>
            )}
          </div>
        </div>
      </div>
      {props.sheetLinked ? (
        <CharacterSheetPanel
          compact
          condensed
          stats={{
            ac: Number(s.ac),
            hpCur: s.hpCur === "" ? NaN : Number(s.hpCur),
            hpMax: Number(s.hpMax),
            speed: Number(s.speed),
            abilities: {
              str: Number(s.pStr),
              dex: Number(s.pDex),
              con: Number(s.pCon),
              int: Number(s.pInt),
              wis: Number(s.pWis),
              cha: Number(s.pCha),
            },
          }}
        />
      ) : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div>
              <div style={{ color: theme.colors.muted, marginBottom: 6 }}>
                {translateUi("Player name")}{props.playerNameLocked ? translateUi(" (account owner)") : ""}
              </div>
              {props.playerNameLocked
                ? <div>{s.playerName}</div>
                : <Input value={s.playerName} onChange={(e) => h.setPlayerName(e.target.value)} />}
            </div>
            <div>
              <div style={{ color: theme.colors.muted, marginBottom: 6 }}>{translateUi("Character name")}</div>
              <Input value={s.characterName} onChange={(e) => h.setCharacterName(e.target.value)} />
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div>
              <div style={{ color: theme.colors.muted, marginBottom: 6 }}>{translateUi("Class")}</div>
              <Input value={s.clazz} onChange={(e) => h.setClazz(e.target.value)} />
            </div>
            <div>
              <div style={{ color: theme.colors.muted, marginBottom: 6 }}>{translateUi("Species")}</div>
              <Input value={s.species} onChange={(e) => h.setSpecies(e.target.value)} />
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div>
              <div style={{ color: theme.colors.muted, marginBottom: 6 }}>{translateUi("Level")}</div>
              <Input value={s.lvl} onChange={(e) => h.setLvl(digitsOnly(e.target.value))} inputMode="numeric" />
            </div>
            <div>
              <div style={{ color: theme.colors.muted, marginBottom: 6 }}>{translateUi("AC")}</div>
              <Input value={s.ac} onChange={(e) => h.setAc(digitsOnly(e.target.value))} inputMode="numeric" />
            </div>
          </div>

          <div>
            <div style={{ color: theme.colors.muted, marginBottom: 6 }}>{translateUi("Speed")}</div>
            <Input value={s.speed} onChange={(e) => h.setSpeed(digitsOnly(e.target.value))} placeholder="30" inputMode="numeric" />
          </div>

          <div>
            <div style={{ color: theme.colors.muted, marginBottom: 6 }}>{translateUi("Ability scores")}</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
              <Score label={translateUi("STR")} value={s.pStr} onChange={h.setPStr} />
              <Score label={translateUi("DEX")} value={s.pDex} onChange={h.setPDex} />
              <Score label={translateUi("CON")} value={s.pCon} onChange={h.setPCon} />
              <Score label={translateUi("INT")} value={s.pInt} onChange={h.setPInt} />
              <Score label={translateUi("WIS")} value={s.pWis} onChange={h.setPWis} />
              <Score label={translateUi("CHA")} value={s.pCha} onChange={h.setPCha} />
            </div>
          </div>

          <div>
            <div style={{ color: theme.colors.muted, marginBottom: 6 }}>{translateUi("HP")}</div>
            <Input
              value={s.hpMax}
              onChange={(e) => {
                const v = digitsOnly(e.target.value);
                h.setHpMax(v);
                if (props.mode === "create") h.setHpCur(v);
              }}
              inputMode="numeric"
            />

          </div>
        </>
      )}
      {props.mode === "edit" && (
        <label style={{ display: "grid", gap: 6, color: theme.colors.muted }}>
          {translateUi("Current HP")}
          <Input value={s.hpCur} onChange={(e) => h.setHpCur(digitsOnly(e.target.value))} inputMode="numeric" />
        </label>
      )}
    </div>
  );
}

function Score(props: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <div style={{ fontSize: "var(--fs-medium)", color: theme.colors.muted, marginBottom: 4 }}>{props.label}</div>
      <Input value={props.value} onChange={(e) => props.onChange(e.target.value.replace(/[^0-9]/g, ""))} inputMode="numeric" />
    </div>
  );
}
