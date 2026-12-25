"use client";

import { Film } from "lucide-react";
import { EmptyState } from "../../components/ui";
import type { CreationChatAsset } from "./creation-chat-api";
import type { CreationCopy } from "./creation-copy";

export function AssetTray({
  assets,
  copy,
}: {
  readonly assets: readonly CreationChatAsset[];
  readonly copy: CreationCopy;
}) {
  return (
    <section
      aria-label={copy.assetsHeading}
      className="flex flex-col gap-3 border-2 border-border bg-paper-raised p-4"
    >
      <h2 className="m-0 text-h3 font-semibold text-ink">{copy.assetsHeading}</h2>
      {assets.length === 0 ? (
        <EmptyState title={copy.assetsHeading} description={copy.assetsEmpty} />
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {assets.map((asset) => {
            const dims =
              asset.masterW && asset.masterH ? `${asset.masterW}×${asset.masterH}` : null;
            const kb = Math.max(1, Math.round(asset.sizeBytes / 1024));
            return (
              <li
                key={asset.id}
                className="flex items-center justify-between gap-2 border border-border-subtle bg-paper px-3 py-2 text-small"
              >
                <span className="flex min-w-0 items-center gap-2 text-ink">
                  <Film aria-hidden="true" className="size-4 shrink-0 text-ink-muted" />
                  <span className="truncate font-mono text-label">{asset.mediaType}</span>
                </span>
                <span className="shrink-0 font-mono text-label text-ink-muted tabular-nums">
                  {dims ? `${dims} · ` : ""}
                  {kb} KiB
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
