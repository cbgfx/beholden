import { useUiMessages } from "@beholden/shared/i18n/useUiTranslation";
// web-dm/src/app/useBinderActions.ts
// Global refresh (meta + campaigns + binders) plus Binder create/rename/delete handlers and the
// Binder list/modal state they operate on.
import { useCallback, useRef, useState } from "react";
import type { Dispatch } from "react";
import { api } from "@/services/api";
import type { Campaign, Meta } from "@/domain/types/domain";
import type { Action } from "@/store/actions";
import type { ConfirmOptions } from "@/confirm/ConfirmContext";
import { createBinder, deleteBinder, fetchBinders, updateBinderIdentity, type BinderSummary } from "@/services/binderApi";

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

export type BinderModalState = { mode: "create" } | { mode: "rename"; binder: BinderSummary } | null;

export function useBinderActions(dispatch: Dispatch<Action>, confirm: ConfirmFn) {
  const translateMessage = useUiMessages("dmUi");
  const [binders, setBinders] = useState<BinderSummary[]>([]);
  const [bindersLoaded, setBindersLoaded] = useState(false);
  const [campaignsLoaded, setCampaignsLoaded] = useState(false);
  const [binderModal, setBinderModal] = useState<BinderModalState>(null);
  const refreshAllInFlight = useRef<Promise<void> | null>(null);

  const refreshAll = useCallback(() => {
    if (refreshAllInFlight.current) return refreshAllInFlight.current;
    const request = (async () => {
      // Each section can render independently; a slow Binder request must not hide campaigns.
      const results = await Promise.allSettled([
        api<Meta>("/api/meta").then((meta) => dispatch({ type: "setMeta", meta })),
        api<Campaign[]>("/api/campaigns").then((campaigns) => {
          dispatch({ type: "setCampaigns", campaigns });
          dispatch({ type: "autoSelectFirstCampaign", campaigns });
          setCampaignsLoaded(true);
        }),
        fetchBinders().then((rows) => {
          setBinders(rows);
          setBindersLoaded(true);
        }),
      ]);
      const failure = results.find((result) => result.status === "rejected");
      if (failure?.status === "rejected") throw failure.reason;
    })();
    refreshAllInFlight.current = request;
    const clear = () => {
      if (refreshAllInFlight.current === request) refreshAllInFlight.current = null;
    };
    void request.then(clear, clear);
    return request;
  }, [dispatch]);

  const handleCreateBinder = useCallback(async (name: string, color: string, currentDate: number) => {
    const created = await createBinder(name, color, currentDate);
    setBinders((current) => [created, ...current.filter((item) => item.id !== created.id)]);
  }, []);

  const handleEditBinder = useCallback(async (binderId: string, name: string, color: string, currentDate: number) => {
    const updated = await updateBinderIdentity(binderId, name, color, currentDate);
    setBinders((current) => current.map((item) => item.id === updated.id ? updated : item));
  }, []);

  const handleDeleteBinder = useCallback(async (binderId: string) => {
    const binder = binders.find((item) => item.id === binderId);
    if (!binder) return;
    if (!(await confirm({
      title: "Delete Binder",
      message: `Delete “${binder.name}”? Attached campaigns will be kept and detached.`,
      confirmLabel: translateMessage("Delete Binder"),
      intent: "danger",
    }))) return;
    await deleteBinder(binderId);
    setBinders((current) => current.filter((item) => item.id !== binderId));
    await refreshAll();
  }, [binders, confirm, refreshAll, translateMessage]);

  return {
    binders,
    bindersLoaded,
    campaignsLoaded,
    binderModal,
    setBinderModal,
    refreshAll,
    handleCreateBinder,
    handleEditBinder,
    handleDeleteBinder,
  };
}
