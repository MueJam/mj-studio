import type { ComponentProps, RefObject } from "react";
import { CapabilityFallback } from "../viewport/capability-fallback";
import type { StudioTheme } from "../viewport/types";

export function StudioShellBlocked(p: {
  readonly rootRef: RefObject<HTMLDivElement | null>;
  readonly theme: StudioTheme;
  readonly decision: ComponentProps<typeof CapabilityFallback>["decision"];
  readonly errorMessage: string | null;
  readonly billing: { readonly onNavigateBilling?: () => void };
}) {
  return (
    <div
      ref={p.rootRef}
      className="studio"
      data-testid="studio-workspace"
      data-theme={p.theme}
      data-render-count="1"
    >
      <div className="studio__window studio__window--blocked">
        <CapabilityFallback decision={p.decision} errorMessage={p.errorMessage} {...p.billing} />
      </div>
    </div>
  );
}
