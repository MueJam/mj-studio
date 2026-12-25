import { Button } from "../../components/ui/button";
import { Notice } from "../../components/ui/notice";
import { Skeleton } from "../../components/ui/skeleton";
import type { YoutubeCopy } from "./youtube-copy";

export function YoutubeStatusView({
  phase,
  copy,
  onRetry,
}: {
  readonly phase: "loading" | "unavailable" | "error";
  readonly copy: YoutubeCopy;
  readonly onRetry: () => void;
}) {
  if (phase === "loading") return <Skeleton className="h-44 w-full" />;
  if (phase === "unavailable") {
    return (
      <div data-testid="youtube-unavailable">
        <Notice tone="warning">
          <strong>{copy.unavailableTitle}</strong> — {copy.unavailableBody}
        </Notice>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <Notice tone="error">{copy.loadError}</Notice>
      <div>
        <Button type="button" variant="secondary" onClick={onRetry}>
          {copy.retry}
        </Button>
      </div>
    </div>
  );
}
