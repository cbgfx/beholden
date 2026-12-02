import { BUILD_VIEW_FIELDS } from "./characterBuildFields";

type Data = Record<string, any>;
/** Existing controls may edit generated view fields, but the wire makes that an
 * explicit command. Sending a build with arbitrary shadows cannot change its truth. */
export function encodeCharacterBuildMutation<T>(body: T): T {
  if (!body || typeof body !== "object") return body;
  const payload = body as Data;
  const data = payload.characterData;
  if (!data || typeof data !== "object" || !data.characterBuild) return body;
  const entries = Object.entries(data);
  const edits = Object.fromEntries(entries.filter(([key]) => BUILD_VIEW_FIELDS.has(key)));
  return { ...payload, characterData: { ...Object.fromEntries(entries.filter(([key]) => !BUILD_VIEW_FIELDS.has(key))),
    ...(Object.keys(edits).length ? { characterBuildCommand: { type: "edit-view", edits } } : {}) } } as T;
}
