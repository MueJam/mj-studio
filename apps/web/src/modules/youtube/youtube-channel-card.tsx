"use client";

import { Unlink } from "lucide-react";
import { useRef, useState } from "react";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Dialog } from "../../components/ui/dialog";
import type { YoutubeChannelDto } from "./youtube-api";
import type { YoutubeCopy } from "./youtube-copy";

export interface YoutubeChannelCardProps {
  readonly channel: YoutubeChannelDto;
  readonly copy: YoutubeCopy;
  readonly busy: boolean;
  readonly onDisconnect: (channelId: string) => Promise<void>;
}

export function YoutubeChannelCard({ channel, copy, busy, onDisconnect }: YoutubeChannelCardProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const openerRef = useRef<HTMLElement | null>(null);

  function openDialog(): void {
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setConfirmOpen(true);
  }

  function closeDialog(): void {
    setConfirmOpen(false);
    queueMicrotask(() => {
      if (openerRef.current?.isConnected) openerRef.current.focus();
    });
  }

  return (
    <article
      data-testid={`youtube-channel-${channel.channelId}`}
      className="flex flex-wrap items-center justify-between gap-3 border-2 border-border bg-paper-raised p-4"
    >
      <div className="flex min-w-0 items-center gap-3">
        {channel.avatarUrl !== null ? (
          <img
            src={channel.avatarUrl}
            alt={channel.title}
            width={44}
            height={44}
            className="size-11 shrink-0 rounded-full border border-border object-cover"
          />
        ) : null}
        <div className="flex min-w-0 flex-col gap-1">
          <strong className="truncate text-body font-semibold text-ink">{channel.title}</strong>
          <Badge tone={channel.isActive ? "success" : "warning"}>
            {channel.isActive ? copy.connectedBadge : copy.disconnectedBadge}
          </Badge>
        </div>
      </div>

      <Button type="button" variant="danger" disabled={busy} onClick={openDialog}>
        <span className="inline-flex items-center gap-1.5">
          <Unlink aria-hidden="true" className="size-4" />
          <span>{copy.disconnect}</span>
        </span>
      </Button>

      <Dialog
        open={confirmOpen}
        onOpenChange={(next) => {
          if (!next) closeDialog();
        }}
        title={copy.confirmDisconnectTitle}
        description={copy.confirmDisconnectBody}
        closeLabel={copy.cancel}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={closeDialog}>
              {copy.cancel}
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={busy}
              data-testid="confirm-youtube-disconnect"
              onClick={() => {
                void onDisconnect(channel.channelId).then(() => closeDialog());
              }}
            >
              {copy.disconnect}
            </Button>
          </>
        }
      />
    </article>
  );
}
