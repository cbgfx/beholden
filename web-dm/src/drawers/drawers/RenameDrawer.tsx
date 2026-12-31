import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import React from "react";
import { Button } from "@/ui/Button";
import { Input } from "@/ui/Input";
import { api, jsonInit } from "@/services/api";
import { useStore, type DrawerState } from "@/store";
import type { Adventure, Encounter } from "@/domain/types/domain";
import type { DrawerContent } from "@/drawers/types";
import { useFillOnce } from "@/drawers/useFillOnce";
import { useSaveOnce } from "@/drawers/useSaveOnce";
import { putEncounter } from "@/services/encounterApi";

type RenameDrawerState = Exclude<
  Extract<
    DrawerState,
    | { type: "createAdventure"; campaignId: string }
    | { type: "editAdventure"; adventureId: string }
    | { type: "createEncounter"; adventureId: string }
    | { type: "editEncounter"; encounterId: string }
  >,
  null
>;

// A single-field rename/create drawer for Adventures and Encounters. Campaigns need color/Binder/
// current-date/active-status fields alongside the name, so they get their own CampaignNameDrawer.
export function RenameDrawer(props: {
  drawer: RenameDrawerState;
  close: () => void;
}): DrawerContent {
  const translateUi = useUiTranslation("dmUi");
  const { state, dispatch } = useStore();
  const scopeRef = React.useRef(state.selectedCampaignId);
  scopeRef.current = state.selectedCampaignId;
  const adventureScopeRef = React.useRef(state.selectedAdventureId);
  adventureScopeRef.current = state.selectedAdventureId;
  const [name, setName] = React.useState("");

  const { saving, once } = useSaveOnce();

  const d = props.drawer;
  const entry = d.type === "editAdventure" ? state.adventures.find((x) => x.id === d.adventureId)
    : d.type === "editEncounter" ? state.encounters.find((x) => x.id === d.encounterId)
    : { name: "" };
  useFillOnce(d, entry, (opened) => setName(opened.name));

  const submit = () => once(async () => {
    const safeName = (fallback: string) => {
      const s = name.trim();
      return s.length ? s : fallback;
    };

    switch (d.type) {
      case "createAdventure": {
        const adventure = await api<Adventure>(`/api/campaigns/${d.campaignId}/adventures`, jsonInit("POST", { name: safeName("New Adventure") }));
        if (scopeRef.current === d.campaignId) dispatch({ type: "upsertAdventure", adventure });
        props.close();
        return;
      }
      case "editAdventure":
        await api(`/api/adventures/${d.adventureId}`, jsonInit("PUT", { name: safeName("Adventure") }));
        props.close();
        return;
      case "createEncounter": {
        const encounter = await api<Encounter>(`/api/adventures/${d.adventureId}/encounters`, jsonInit("POST", { name: safeName("New Encounter") }));
        if (scopeRef.current === encounter.campaignId && adventureScopeRef.current === d.adventureId) {
          dispatch({ type: "upsertEncounter", encounter });
        }
        props.close();
        return;
      }
      case "editEncounter":
        await putEncounter(d.encounterId, { name: safeName("Encounter") });
        props.close();
        return;
      default:
        props.close();
    }
  });

  return {
    body: (
      <div style={{ display: "grid", gap: 18 }}>
        <div style={{ display: "grid", gap: 10 }}>
          <div style={{ fontSize: "var(--fs-medium)", opacity: 0.8 }}>{translateUi("Name")}</div>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void submit();
              }
            }}
            placeholder={translateUi("Name")}
          />
        </div>
      </div>
    ),
    footer: (
      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
        <Button variant="ghost" onClick={props.close}>
          {translateUi("Cancel")}
        </Button>
        <Button onClick={submit} disabled={saving}>{translateUi("Save")}</Button>
      </div>
    )
  };
}
