import { useEffect, useRef } from "react";
import {
  addDeityDomain, removeDeityDomain, createBinderReference, updateBinderReference,
  setBinderOrganizationLeaderCharacter, uploadBinderReferenceImage, uploadLocationMap,
  type BinderReferenceInput, type BinderReferenceType,
} from "@/services/binderReferenceApi";
import { syncBinderMentions } from "@/services/binderLoreApi";

export type ReferenceCreationDetails = {
  domainIds: string[];
  image: File | null;
  map: File | null;
};

type Draft = {
  /** Identifies this filled-in form, so a retry can't create a second record. */
  token: string;
  attempted: boolean;
  image?: File;
  map?: File;
  characterLeader?: string;
};

function newDraft(): Draft {
  // randomUUID only exists on secure pages, and Beholden is often opened over a plain LAN address.
  const token = globalThis.crypto?.randomUUID?.()
    ?? `binder-${Date.now().toString(36)}-${Math.random().toString(36).slice(2).padEnd(12, "0")}`;
  return { token, attempted: false };
}

/**
 * Creates a Binder record with its relationships and uploads. A retry completes the same record.
 *
 * A request can succeed even when its reply is lost, so a retry goes by what the server says it
 * has saved, not by which replies arrived here.
 */
export function useReferenceCreation(binderId: string, type: BinderReferenceType, isOpen: boolean) {
  const draftRef = useRef<Draft | null>(null);
  useEffect(() => { draftRef.current = null; }, [binderId, type, isOpen]);

  const create = async (input: BinderReferenceInput, details: ReferenceCreationDetails) => {
    const characterId = input.leaderId?.startsWith("character:") ? input.leaderId.slice(10) : null;
    const fields = characterId ? { ...input, leaderId: undefined } : input;
    const draft = draftRef.current ??= newDraft();
    const retrying = draft.attempted;
    draft.attempted = true;
    let record = await createBinderReference(binderId, type, fields, draft.token);
    // A retry gets the earlier record back, so apply anything changed in the form since.
    if (retrying) record = await updateBinderReference(binderId, type, record.id, fields);
    if (characterId && draft.characterLeader !== characterId) {
      await setBinderOrganizationLeaderCharacter(binderId, record.id, characterId);
      draft.characterLeader = characterId;
    } else if (!characterId) draft.characterLeader = undefined;
    if (type === "deities") {
      const saved = new Set((record.domains ?? []).map((domain) => domain.id));
      for (const id of saved) {
        if (!details.domainIds.includes(id)) await removeDeityDomain(binderId, record.id, id);
      }
      for (const id of details.domainIds) {
        if (!saved.has(id)) await addDeityDomain(binderId, record.id, id);
      }
    }
    if (details.image && draft.image !== details.image) {
      await uploadBinderReferenceImage(binderId, type, record.id, details.image);
      draft.image = details.image;
    }
    if (details.map && draft.map !== details.map) {
      await uploadLocationMap(binderId, record.id, details.map);
      draft.map = details.map;
    }
    await syncBinderMentions(binderId, record.id, "description", input.description);
    if (type === "deities") await syncBinderMentions(binderId, record.id, "dm_notes", input.dmNotes ?? null);
    return record.id;
  };
  /** True once saving has been tried, when the record may exist even if no reply arrived. */
  return { create, mayHaveSaved: () => draftRef.current?.attempted === true };
}
