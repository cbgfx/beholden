import type { MentionOption } from "@beholden/shared/ui/useMentionAutocomplete";
import type { BinderRecordOption } from "@/services/binderLoreApi";

/** These describe other records (a mortal's race or position, a deity's domain) and are picked in
 * their own fields, so "@" never offers them. */
const NOT_MENTIONABLE = new Set(["race", "position", "domain"]);

/** The records "@" may offer. Every editor with mentions uses this, so they all follow one rule.
 * `ownId` is the record being written about, which has no reason to mention itself. */
export function binderMentionOptions(records: BinderRecordOption[], ownId?: string): MentionOption[] {
  return records
    .filter((record) => record.id !== ownId && !NOT_MENTIONABLE.has(record.type))
    .map((record) => ({ id: record.id, label: record.name, href: record.route, type: record.type }));
}
