import { Select } from "@/ui/Select";
import type React from "react";
import { classOptionGroups } from "@beholden/shared/domain/classFeatureChoices";
import { projectBuildClassForm } from "@beholden/shared/domain/characterBuildForms";
import type { FormState } from "./utils/CharacterCreatorFormUtils";

export function ClassOptionOwnership({ form, setForm }: { form: FormState; setForm: React.Dispatch<React.SetStateAction<FormState>> }) {
  const contexts = form.classOptionContexts ?? [];
  if (contexts.length < 2) return null;
  return <section aria-label="Class option ownership" style={{ marginBottom: 20 }}>
    <h2>Class options</h2>
    <p>Choose the options granted by each class.</p>
    {contexts.flatMap((context) => classOptionGroups(context.detail, context.level).map((group) => <label key={`${context.owner}:${group.key}`} style={{ display: "block", marginTop: 10 }}>
      {context.detail.name}: {group.name}{" "}
      <Select style={{ maxWidth: "100%" }} aria-label={`${context.detail.name}: ${group.name}`} value={form.chosenFeatureChoices[group.key]?.length === 1 ? form.chosenFeatureChoices[group.key][0] : ""}
        onChange={(event) => {
          const option = group.options.find((entry: { id: string }) => entry.id === event.target.value);
          if (!option) return;
          setForm((previous) => {
            const updated = { ...previous, chosenFeatureChoices: { ...previous.chosenFeatureChoices, [group.key]: [option.id] } };
            const primary = contexts.find((entry) => entry.owner === previous.classEntryId) ?? contexts[0]!;
            return projectBuildClassForm(updated, primary.detail, primary.owner, previous.level);

          });
        }}>
        <option value="">Choose an option</option>
        {group.options.map((option: { id: string; name: string }) => <option key={option.id} value={option.id}>{option.name}</option>)}
      </Select>
    </label>))}
  </section>;
}
