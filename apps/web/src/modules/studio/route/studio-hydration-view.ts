import type { HydrationResult } from "../runtime-bridge/hydrate-project";
import type { StudioCopy } from "../runtime-bridge/studio-copy";

export type NonReadyHydrationState =
  | Exclude<HydrationResult, { kind: "ready" }>
  | { readonly kind: "loading" };

export interface HydrationCopyView {
  readonly title: string;
  readonly description: string;
  readonly tone: "info" | "error" | "offline";
  readonly role: "status" | "alert";
  readonly testId: string;
  readonly scope?: "local" | "cloud";
}

export function resolveHydrationCopyView(
  state: NonReadyHydrationState,
  copy: StudioCopy,
): HydrationCopyView {
  switch (state.kind) {
    case "loading":
      return {
        title: copy.loadingProject,
        description: "",
        tone: "info",
        role: "status",
        testId: "studio-loading",
      };
    case "unauthenticated":
      return {
        title: copy.signInTitle,
        description: copy.signInBody,
        tone: "info",
        role: "status",
        testId: "studio-unauthenticated",
      };
    case "forbidden":
      return {
        title: copy.forbiddenTitle,
        description: copy.forbiddenBody,
        tone: "error",
        role: "alert",
        testId: "studio-forbidden",
      };
    case "not_found":
      return {
        title: copy.notFoundTitle,
        description: state.scope === "local" ? copy.localNotFoundBody : copy.cloudNotFoundBody,
        tone: "info",
        role: "status",
        testId: "studio-not-found",
        scope: state.scope,
      };
    case "corrupt":
      return {
        title: copy.corruptTitle,
        description: copy.corruptBody,
        tone: "error",
        role: "alert",
        testId: "studio-corrupt",
      };
    case "offline":
      return {
        title: copy.offlineTitle,
        description: copy.offlineBody,
        tone: "offline",
        role: "status",
        testId: "studio-offline",
      };
  }
}
