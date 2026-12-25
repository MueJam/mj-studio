import { cx } from "../../lib/cx";

export interface SkeletonProps {
  readonly lines?: number;
  readonly className?: string;
}

export function Skeleton({ lines = 1, className }: SkeletonProps) {
  const count = Math.max(1, Math.min(12, Math.floor(lines)));
  return (
    <div aria-hidden="true" className={cx("flex w-full flex-col gap-2", className)}>
      {Array.from({ length: count }, (_, index) => (
        <div
          key={index}
          className={cx("mj-skeleton h-4", index === count - 1 && count > 1 ? "w-2/3" : "w-full")}
        />
      ))}
    </div>
  );
}
