import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { theme } from "@/theme/theme";
import React from "react";
import { Button } from "@/ui/Button";
import { api, jsonInit } from "@/services/api";
import { imageUploadForm } from "@beholden/shared/api/imageUpload";
import { useStore, type DrawerState } from "@/store";
import type { DrawerContent } from "@/drawers/types";
import { changedFields, useFillOnce } from "@/drawers/useFillOnce";
import { PlayerForm, type PlayerFormHandlers, type PlayerFormState } from "@/drawers/drawers/player/PlayerForm";
import { useConfirm } from "@/confirm/ConfirmContext";
import { PlayerBackgroundNote } from "@/views/CampaignView/components/PlayerBackground";

function number(value: string, fallback: number) {
  return value.trim() && Number.isFinite(Number(value)) ? Number(value) : fallback;
}

type PlayerDrawerState = Exclude<Extract<DrawerState, { type: "createPlayer"; campaignId: string } | { type: "editPlayer"; playerId: string }>, null>;

const DEFAULT_PLAYER_FORM: PlayerFormState = {
  playerName: "", characterName: "", clazz: "", species: "",
  lvl: "1", ac: "10", speed: "30",
  pStr: "10", pDex: "10", pCon: "10", pInt: "10", pWis: "10", pCha: "10",
  hpMax: "10", hpCur: "10",
};

export function PlayerDrawer(props: {
  drawer: PlayerDrawerState;
  close: () => void;
  refreshCampaign: (cid: string) => Promise<void>;
}): DrawerContent {
  const translateUi = useUiTranslation("dmUi");
  const { state } = useStore();
  const confirm = useConfirm();
  const close = props.close;

  const [form, setForm] = React.useState<PlayerFormState>(DEFAULT_PLAYER_FORM);

  // Pending image for create mode (held locally until player is created).
  const [pendingImage, setPendingImage] = React.useState<{ file: File; previewUrl: string } | null>(null);
  // A refused save keeps the drawer open and says why. It used to throw out of the click handler,
  // so the drawer stayed open with no word of what went wrong - and the server now refuses things
  // like a level of 35 that it used to store without comment.
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const imageInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    // Clear pending image whenever the drawer changes.
    setPendingImage((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });

    // Edit forms are initialized by useFillOnce. Resetting them here can overwrite
    // the loaded values when React replays mount effects in development.
    if (props.drawer.type === "createPlayer") setForm(DEFAULT_PLAYER_FORM);
  }, [props.drawer]);

  const drawer = props.drawer;
  const editPlayer = drawer.type === "editPlayer"
    ? state.players.find((p) => p.id === drawer.playerId) ?? null
    : null;
  // Current image URL to display: local preview (create) or stored URL (edit).
  const displayImageUrl = pendingImage?.previewUrl ?? editPlayer?.imageUrl ?? null;

  // The player was removed while the drawer was open: there is nothing left to edit.
  const editedPlayerIsGone = drawer.type === "editPlayer" && !editPlayer;
  React.useEffect(() => { if (editedPlayerIsGone) close(); }, [editedPlayerIsGone, close]);

  // A new player that was saved, but not the portrait. Saving again finishes that one.
  const createdId = React.useRef<string | null>(null);
  // What the boxes were filled with, so a save can tell which of them the DM changed.
  const loaded = React.useRef<PlayerFormState | null>(null);
  useFillOnce(props.drawer, editPlayer, (p) => {
    const next: PlayerFormState = {
      playerName: p.playerName ?? "",
      characterName: p.characterName ?? "",
      clazz: p.class ?? "",
      species: p.species ?? "",
      hpMax: String(p.hpMax),
      hpCur: String(p.hpCurrent),
      ac: String(p.ac),
      lvl: String(p.level),
      // The stored (base) speed: `speed` has the player's conditions applied, and saving that
      // back would bake a grapple into the character.
      speed: String(p.baseSpeed ?? p.speed ?? 30),
  pStr: String(p.str ?? 10),
  pDex: String(p.dex ?? 10),
  pCon: String(p.con ?? 10),
  pInt: String(p.int ?? 10),
  pWis: String(p.wis ?? 10),
  pCha: String(p.cha ?? 10)
    };
    loaded.current = next;
    setForm(next);
  });

  async function handleImageSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (props.drawer.type === "editPlayer") {
      // Immediate upload in edit mode.
      const fd = await imageUploadForm(file);
      await api<unknown>(`/api/players/${props.drawer.playerId}/image`, { method: "POST", body: fd });
    } else {
      // Hold the file until the player is created.
      setPendingImage((prev) => {
        if (prev) URL.revokeObjectURL(prev.previewUrl);
        return { file, previewUrl: URL.createObjectURL(file) };
      });
    }
  }

  async function handleImageRemove() {
    if (props.drawer.type === "editPlayer") {
      await api<unknown>(`/api/players/${props.drawer.playerId}/image`, { method: "DELETE" });
    } else {
      setPendingImage((prev) => {
        if (prev) URL.revokeObjectURL(prev.previewUrl);
        return null;
      });
    }
  }

  const submit = React.useCallback(async () => {
    setSaving(true);
    setError(null);
    try {
      await save();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : translateUi("Could not save this player."));
    } finally {
      setSaving(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, pendingImage, props]);

  const save = async () => {
    const d = props.drawer;
    if (d.type === "createPlayer") {
      const pName = form.playerName.trim() || "Player";
      const cName = form.characterName.trim() || "Character";
      const hp = Number(form.hpMax) || 1;
      const fields = {
          playerName: pName,
          characterName: cName,
          class: form.clazz.trim(),
          species: form.species.trim(),
          hpMax: hp,
          hpCurrent: hp,
          ac: number(form.ac, 10),
          level: Number(form.lvl) || 1,
          speed: number(form.speed, 30),
          str: Number(form.pStr) || 10,
          dex: Number(form.pDex) || 10,
          con: Number(form.pCon) || 10,
          int: Number(form.pInt) || 10,
          wis: Number(form.pWis) || 10,
          cha: Number(form.pCha) || 10
      };
      if (createdId.current) await api(`/api/players/${createdId.current}`, jsonInit("PUT", fields));
      else createdId.current = (await api<{ id: string }>(`/api/campaigns/${d.campaignId}/players`, jsonInit("POST", fields))).id;
      if (pendingImage) {
        const fd = await imageUploadForm(pendingImage.file);
        await api<unknown>(`/api/players/${createdId.current}/image`, { method: "POST", body: fd });
        URL.revokeObjectURL(pendingImage.previewUrl);
      }
      props.close();
      return;
    }

    const changed = changedFields(loaded.current, form);

    const patch = {
      ...(changed.playerName !== undefined ? { playerName: changed.playerName.trim() } : {}),
      ...(changed.characterName !== undefined ? { characterName: changed.characterName.trim() } : {}),
      ...(changed.clazz !== undefined ? { class: changed.clazz.trim() } : {}),
      ...(changed.species !== undefined ? { species: changed.species.trim() } : {}),
      ...(changed.hpMax !== undefined ? { hpMax: number(changed.hpMax, 1) } : {}),
      ...(changed.hpCur !== undefined ? { hpCurrent: number(changed.hpCur, 0) } : {}),
      ...(changed.ac !== undefined ? { ac: number(changed.ac, 10) } : {}),
      ...(changed.lvl !== undefined ? { level: number(changed.lvl, 1) } : {}),
      ...(changed.speed !== undefined ? { speed: number(changed.speed, 30) } : {}),
      ...(changed.pStr !== undefined ? { str: number(changed.pStr, 10) } : {}),
      ...(changed.pDex !== undefined ? { dex: number(changed.pDex, 10) } : {}),
      ...(changed.pCon !== undefined ? { con: number(changed.pCon, 10) } : {}),
      ...(changed.pInt !== undefined ? { int: number(changed.pInt, 10) } : {}),
      ...(changed.pWis !== undefined ? { wis: number(changed.pWis, 10) } : {}),
      ...(changed.pCha !== undefined ? { cha: number(changed.pCha, 10) } : {}),
    };
    if (Object.keys(patch).length > 0) await api(`/api/players/${d.playerId}`, jsonInit("PUT", patch));
    props.close();
  };

  const deletePlayer = React.useCallback(async () => {
    const d = props.drawer;
    if (d.type !== "editPlayer") return;
    const player = state.players.find((p) => p.id === d.playerId);
    const isWebPlayer = Boolean(player?.userId);
    if (
      !(await confirm({
        title: isWebPlayer ? "Remove from Campaign" : "Delete Character",
        message: isWebPlayer
          ? "Remove this character from the campaign? They can re-join later."
          : "Delete this character? This cannot be undone.",
        intent: "danger"
      }))
    )
      return;
    await api(`/api/players/${d.playerId}`, { method: "DELETE" });
    props.close();
  }, [confirm, props, state.players]);

  const handlers: PlayerFormHandlers = React.useMemo(
    () => ({
      setPlayerName: (v) => setForm((s) => ({ ...s, playerName: v })),
      setCharacterName: (v) => setForm((s) => ({ ...s, characterName: v })),
      setClazz: (v) => setForm((s) => ({ ...s, clazz: v })),
      setSpecies: (v) => setForm((s) => ({ ...s, species: v })),
      setLvl: (v) => setForm((s) => ({ ...s, lvl: v })),
      setAc: (v) => setForm((s) => ({ ...s, ac: v })),
      setSpeed: (v) => setForm((s) => ({ ...s, speed: v })),
      setPStr: (v) => setForm((s) => ({ ...s, pStr: v })),
      setPDex: (v) => setForm((s) => ({ ...s, pDex: v })),
      setPCon: (v) => setForm((s) => ({ ...s, pCon: v })),
      setPInt: (v) => setForm((s) => ({ ...s, pInt: v })),
      setPWis: (v) => setForm((s) => ({ ...s, pWis: v })),
      setPCha: (v) => setForm((s) => ({ ...s, pCha: v })),
      setHpMax: (v) => setForm((s) => ({ ...s, hpMax: v })),
      setHpCur: (v) => setForm((s) => ({ ...s, hpCur: v }))
    }),
    []
  );

  return {
    body: (
      <>
        <input
          ref={imageInputRef}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          style={{ display: "none" }}
          onChange={handleImageSelected}
        />
        {error ? (
          <div role="alert" style={{ marginBottom: 10, fontSize: "var(--fs-small)", color: theme.colors.red }}>{error}</div>
        ) : null}
        <PlayerForm
          mode={props.drawer.type === "createPlayer" ? "create" : "edit"}
          state={form}
          handlers={handlers}
          playerNameLocked={Boolean(editPlayer?.userId)}
          sheetLinked={Boolean(editPlayer?.characterId)}
          imageUrl={displayImageUrl}
          onImageClick={() => imageInputRef.current?.click()}
          onImageRemove={handleImageRemove}
        />
        {editPlayer && (
          <div style={{ marginTop: 12 }}>
            <PlayerBackgroundNote key={editPlayer.id} campaignId={editPlayer.campaignId} playerId={editPlayer.id} />
          </div>
        )}
      </>
    ),
    footer: (
      <div style={{ display: "flex", gap: 10, justifyContent: "space-between", alignItems: "center" }}>
        <div>
          {props.drawer.type === "editPlayer" ? (
            <Button variant="danger" onClick={deletePlayer}>
              {translateUi("Delete")}
            </Button>
          ) : null}
        </div>
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
          <Button variant="ghost" onClick={props.close}>
            {translateUi("Cancel")}
          </Button>
          <Button onClick={submit} disabled={saving}>{translateUi("Save")}</Button>
        </div>
      </div>
    )
  };
}
