import type React from "react";
import { SectionTitle as SharedSectionTitle } from "@beholden/shared/ui/SectionTitle";
import { C } from "@/lib/theme";

type Props = Omit<React.ComponentProps<typeof SharedSectionTitle>, "color"> & { color?: string };

/** The small heading with a thin rule that opens every section of the player app. */
export function SectionTitle({ color = C.accentHl, ...props }: Props) {
  return <SharedSectionTitle {...props} color={color} />;
}
