import { cx } from "../../lib/cx";
import type { BrandKitRecord } from "./brand-kits-api";

export function BrandKitsList({
  kits,
  activeId,
  ariaLabel,
  onSelect,
}: {
  readonly kits: readonly BrandKitRecord[];
  readonly activeId: string;
  readonly ariaLabel: string;
  readonly onSelect: (id: string) => void;
}) {
  return (
    <ul aria-label={ariaLabel} className="flex flex-col gap-2">
      {kits.map((kit) => (
        <li key={kit.id}>
          <button
            type="button"
            aria-pressed={kit.id === activeId}
            onClick={() => onSelect(kit.id)}
            className={cx(
              "mj-focus-ring flex min-h-11 w-full items-center justify-between border-2 px-3 text-start text-small font-semibold",
              kit.id === activeId
                ? "border-iris bg-iris-soft text-iris"
                : "border-border bg-paper-raised text-ink hover:bg-paper-deep",
            )}
          >
            <span className="truncate">{kit.name}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
