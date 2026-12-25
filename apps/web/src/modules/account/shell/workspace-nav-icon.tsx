import {
  Clapperboard,
  CreditCard,
  FolderKanban,
  Palette,
  Settings,
  Shield,
  Wrench,
} from "lucide-react";
import type { WorkspaceNavId } from "./workspace-nav";

export function WorkspaceNavIcon({
  id,
  className = "size-4 shrink-0",
}: {
  readonly id: WorkspaceNavId;
  readonly className?: string;
}) {
  switch (id) {
    case "projects":
      return <FolderKanban aria-hidden="true" className={className} />;
    case "tools":
      return <Wrench aria-hidden="true" className={className} />;
    case "brand-kits":
      return <Palette aria-hidden="true" className={className} />;
    case "youtube":
      return <Clapperboard aria-hidden="true" className={className} />;
    case "billing":
      return <CreditCard aria-hidden="true" className={className} />;
    case "settings":
      return <Settings aria-hidden="true" className={className} />;
    case "admin":
      return <Shield aria-hidden="true" className={className} />;
  }
}
