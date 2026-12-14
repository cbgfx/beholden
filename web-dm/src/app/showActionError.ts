import { translateUi } from "@/i18n";

export function showActionError(e: unknown) {
  alert(e instanceof Error ? e.message : translateUi("Something went wrong. Please try again."));
}
