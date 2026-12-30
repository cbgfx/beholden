import React from "react";
import type { MentionOption } from "@beholden/shared/ui/useMentionAutocomplete";
import { fetchBinderRecordOptions } from "@/services/binderLoreApi";

/** The Binder records a note can @mention. Undefined when the campaign has no Binder, or this DM
 * cannot read it, which leaves "@" as ordinary text in the editor. */
export function useBinderMentions(binderId: string | null | undefined): MentionOption[] | undefined {
  const [loaded, setLoaded] = React.useState<{ binderId: string; options: MentionOption[] } | null>(null);
  React.useEffect(() => {
    if (!binderId) return;
    let cancelled = false;
    fetchBinderRecordOptions(binderId)
      .then((records) => {
        if (cancelled) return;
        setLoaded({
          binderId,
          options: records.map((record) => ({ id: record.id, label: record.name, href: record.route, type: record.type })),
        });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [binderId]);
  return loaded && loaded.binderId === binderId ? loaded.options : undefined;
}
