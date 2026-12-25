import type { ReactNode } from "react";
import { cx } from "../../lib/cx";
import { Skeleton } from "./skeleton";

export type MediaAspect = "16/9" | "9/16" | "4/3" | "1/1";

const ASPECT_CLASSES: Record<MediaAspect, string> = {
  "16/9": "aspect-video",
  "9/16": "aspect-[9/16]",
  "4/3": "aspect-[4/3]",
  "1/1": "aspect-square",
};

export type MediaFrameState = "ready" | "loading" | "error" | "empty";

export interface MediaFrameProps {
  readonly aspect?: MediaAspect;
  readonly state?: MediaFrameState;
  readonly label?: string;
  readonly caption?: ReactNode;
  readonly fallback?: ReactNode;
  readonly children?: ReactNode;
  readonly className?: string;
}

export function MediaFrame({
  aspect = "16/9",
  state = "ready",
  label,
  caption,
  fallback,
  children,
  className,
}: MediaFrameProps) {
  return (
    <figure
      className={cx("m-0 flex w-full flex-col gap-2", className)}
      aria-label={label}
      data-state={state}
    >
      <div
        className={cx(
          "relative flex w-full items-center justify-center overflow-hidden border-2 border-border bg-night text-on-dark",
          ASPECT_CLASSES[aspect],
        )}
      >
        {state === "loading" ? (
          <div className="w-full p-4">
            <Skeleton lines={2} />
          </div>
        ) : state === "error" || state === "empty" ? (
          <div className="p-4 text-center text-small text-on-dark">
            {fallback ?? (state === "error" ? "Media unavailable" : "No media selected")}
          </div>
        ) : (
          children
        )}
      </div>
      {caption ? <figcaption className="text-small text-ink-muted">{caption}</figcaption> : null}
    </figure>
  );
}
