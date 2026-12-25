import { cx } from "../../lib/cx";
import { Skeleton } from "../ui/skeleton";

export interface WorkspaceSkeletonProps {
  readonly label: string;
  readonly cards?: number;
  readonly className?: string;
}

export function WorkspaceSkeleton({ label, cards = 3, className }: WorkspaceSkeletonProps) {
  const count = Math.max(1, Math.min(6, Math.floor(cards)));
  return (
    <output
      aria-label={label}
      data-testid="workspace-skeleton"
      className={cx("flex w-full flex-col gap-6", className)}
    >
      <span className="sr-only">{label}</span>
      <div className="flex flex-col gap-2">
        <Skeleton className="max-w-xs" />
        <Skeleton className="max-w-md" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: count }, (_, idx) => (
          <div key={idx} className="border-2 border-border-subtle bg-paper-raised p-5">
            <Skeleton lines={3} />
          </div>
        ))}
      </div>
    </output>
  );
}
