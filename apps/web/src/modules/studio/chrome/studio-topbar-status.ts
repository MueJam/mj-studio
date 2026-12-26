import type { CloudSaveState } from "../runtime-bridge/use-cloud-project-sync";
import type { useStudioCopy } from "./copy";

export const SOFT_TOPBAR_ACTION =
  "min-h-9 rounded-full border-transparent bg-transparent px-3 text-small font-semibold text-ink-muted hover:border-border-subtle hover:bg-paper-deep hover:text-ink";
export const TOPBAR_BACK_LINK =
  "mj-focus-ring inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border-subtle bg-paper px-3 text-small font-semibold text-ink hover:bg-paper-deep";
export const TOPBAR_MENU_TRIGGER =
  "min-h-9 min-w-9 rounded-full border-transparent bg-transparent px-2 text-ink-muted hover:border-border-subtle hover:bg-paper-deep hover:text-ink";

export function formatTopbarStatus(
  source: "seed" | "opfs" | "cloud",
  saveState: CloudSaveState,
  revision: number,
  copy: ReturnType<typeof useStudioCopy>,
): { readonly label: string; readonly tone: "info" | "success" | "warning" | "error" } {
  if (source !== "cloud") return { label: copy.cloud.localBadge, tone: "info" };
  if (saveState === "saving") return { label: copy.cloud.saving, tone: "info" };
  if (saveState === "saved") {
    return { label: `${copy.cloud.savedPrefix} v${revision}`, tone: "success" };
  }
  if (saveState === "conflict") return { label: copy.cloud.conflict, tone: "warning" };
  if (saveState === "error") return { label: copy.cloud.error, tone: "error" };
  return { label: `${copy.cloud.cloudBadge} v${revision}`, tone: "info" };
}
