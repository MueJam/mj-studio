"use client";

import { ExternalLink } from "lucide-react";
import { Badge, Button } from "../../components/ui";
import { isSafePreviewUrl } from "./tool-schemas";
import type { StockMediaItem } from "./tools-api";
import type { ToolsCopy } from "./tools-copy";

export function StockResultsList({
  items,
  page,
  copy,
  onPageChange,
}: {
  readonly items: readonly StockMediaItem[];
  readonly page: number;
  readonly copy: ToolsCopy;
  readonly onPageChange: (nextPage: number) => void;
}) {
  return (
    <>
      <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
        {items.map((item) => (
          <li
            key={item.id}
            className="flex flex-col justify-between gap-2 border border-border bg-paper p-3"
          >
            <div className="flex items-center justify-between gap-2">
              <Badge tone="info">{item.kind}</Badge>
              <span className="font-mono text-label text-ink-muted tabular-nums">
                {item.durationSec ? `${item.durationSec}s` : item.provider}
              </span>
            </div>
            <p className="m-0 truncate text-small font-semibold text-ink">
              {item.tags.slice(0, 3).join(", ") || item.provider}
            </p>
            {item.author ? <p className="m-0 text-label text-ink-muted">{item.author}</p> : null}
            {isSafePreviewUrl(item.mediaUrl) ? (
              <a
                href={item.mediaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mj-focus-ring inline-flex min-h-11 items-center gap-1.5 text-small font-semibold text-iris no-underline hover:underline"
              >
                {copy.stockOpenSource}
                <ExternalLink aria-hidden="true" className="size-4 rtl:-scale-x-100" />
              </a>
            ) : null}
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          {copy.stockPrevPage}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={items.length < 12 || page >= 20}
          onClick={() => onPageChange(page + 1)}
        >
          {copy.stockNextPage}
        </Button>
      </div>
    </>
  );
}
