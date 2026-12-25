"use client";

import { useState } from "react";
import { Badge, Button, Field, Input } from "../../components/ui";
import type {
  CreationChatControlAction,
  CreationChatEvent,
  CreationChatJob,
  CreationChatJobStatus,
} from "./creation-chat-api";
import type { CreationCopy } from "./creation-copy";

function statusLabel(status: CreationChatJobStatus, copy: CreationCopy): string {
  const map: Record<CreationChatJobStatus, string> = {
    queued: copy.statusQueued,
    running: copy.statusRunning,
    paused: copy.statusPaused,
    completed: copy.statusCompleted,
    failed: copy.statusFailed,
    cancelled: copy.statusCancelled,
  };
  return map[status];
}

function statusTone(status: CreationChatJobStatus): "info" | "success" | "warning" | "error" {
  if (status === "completed") return "success";
  if (status === "failed") return "error";
  if (status === "paused" || status === "cancelled") return "warning";
  return "info";
}

export function ActiveJobCard({
  job,
  events,
  copy,
  busy,
  onControl,
  onCancel,
  onRetry,
}: {
  readonly job: CreationChatJob;
  readonly events: readonly CreationChatEvent[];
  readonly copy: CreationCopy;
  readonly busy: boolean;
  readonly onControl: (action: CreationChatControlAction, instruction?: string) => void;
  readonly onCancel: () => void;
  readonly onRetry: () => void;
}) {
  const [steerText, setSteerText] = useState("");
  const isTerminal =
    job.status === "completed" || job.status === "failed" || job.status === "cancelled";

  return (
    <section
      aria-label={copy.eventsHeading}
      className="flex flex-col gap-4 border-2 border-border bg-paper-raised p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 text-body font-semibold text-ink">{job.prompt}</p>
        <Badge tone={statusTone(job.status)}>{statusLabel(job.status, copy)}</Badge>
      </div>
      <div className="flex flex-wrap gap-2">
        {job.status === "queued" || job.status === "running" ? (
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => onControl("pause")}
          >
            {copy.pause}
          </Button>
        ) : null}
        {job.status === "paused" ? (
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => onControl("resume")}
          >
            {copy.resume}
          </Button>
        ) : null}
        {!isTerminal ? (
          <Button type="button" variant="danger" disabled={busy} onClick={onCancel}>
            {copy.cancel}
          </Button>
        ) : null}
        {job.status === "failed" || job.status === "cancelled" ? (
          <Button type="button" variant="primary" disabled={busy} onClick={onRetry}>
            {copy.retry}
          </Button>
        ) : null}
      </div>
      {!isTerminal ? (
        <form
          className="flex flex-col gap-2 sm:flex-row sm:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            const trimmed = steerText.trim();
            if (!trimmed) return;
            onControl("steer", trimmed);
            setSteerText("");
          }}
        >
          <div className="flex-1">
            <Field label={copy.steerLabel}>
              <Input
                value={steerText}
                maxLength={500}
                placeholder={copy.steerPlaceholder}
                onChange={(event) => setSteerText(event.target.value)}
              />
            </Field>
          </div>
          <Button
            type="submit"
            variant="secondary"
            disabled={busy || steerText.trim().length === 0}
          >
            {copy.steerSend}
          </Button>
        </form>
      ) : null}
      <div aria-live="polite" className="flex flex-col gap-2 border-t border-border-subtle pt-3">
        <h2 className="m-0 text-small font-semibold text-ink">{copy.eventsHeading}</h2>
        {events.length === 0 ? (
          <p className="m-0 text-small text-ink-muted">{copy.eventsEmpty}</p>
        ) : (
          <ol className="m-0 flex max-h-56 list-none flex-col gap-1.5 overflow-y-auto p-0">
            {events.map((ev) => {
              const msg =
                typeof ev.payload.message === "string" ? ev.payload.message : ev.eventType;
              return (
                <li key={ev.id} className="font-mono text-label text-ink tabular-nums">
                  #{ev.seq} · {ev.eventType}: {msg}
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}
