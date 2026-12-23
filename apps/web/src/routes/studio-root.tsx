import "@muejam/ui/tokens.css";
import "@muejam/ui/primitives.css";
import { StudioWorkspace } from "../features/viewport/studio-workspace";
import { hardNavigate } from "./hard-navigation";

export function StudioRoot() {
  return (
    <main data-document="studio">
      <StudioWorkspace onNavigateBilling={() => hardNavigate("/billing")} />
    </main>
  );
}
