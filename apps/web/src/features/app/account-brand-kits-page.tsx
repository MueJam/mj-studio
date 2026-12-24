import type { BrandKit } from "@muejam/sdk";
import { BrandKitManager } from "../brand-kits/brand-kit-manager";

export function BrandKitsPage({ onApply }: { readonly onApply?: (kit: BrandKit) => void } = {}) {
  return onApply !== undefined ? <BrandKitManager onApply={onApply} /> : <BrandKitManager />;
}
