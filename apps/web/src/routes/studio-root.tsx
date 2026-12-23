import "@muejam/ui/studio.css";
import { SiteStudioShell } from "../features/studio/studio-shell";
import { hardNavigate } from "./hard-navigation";

export function StudioRoot() {
  return (
    <main data-document="studio">
      <SiteStudioShell onNavigateBilling={() => hardNavigate("/billing")} />
    </main>
  );
}
