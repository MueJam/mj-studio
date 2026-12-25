"use client";

import { Send } from "lucide-react";
import { Button, Field, Input } from "../../components/ui";
import type { CreationCopy } from "./creation-copy";

export function CreationPromptForm({
  copy,
  prompt,
  error,
  busy,
  onPromptChange,
  onSubmit,
}: {
  readonly copy: CreationCopy;
  readonly prompt: string;
  readonly error: string | null;
  readonly busy: boolean;
  readonly onPromptChange: (value: string) => void;
  readonly onSubmit: (event: React.FormEvent) => void;
}) {
  return (
    <form
      onSubmit={onSubmit}
      className="flex flex-col gap-3 border-2 border-border bg-paper-raised p-5"
    >
      <Field label={copy.promptLabel} required error={error}>
        <Input
          value={prompt}
          maxLength={4000}
          placeholder={copy.promptPlaceholder}
          onChange={(event) => onPromptChange(event.target.value)}
        />
      </Field>
      <Button type="submit" disabled={busy} className="w-fit">
        <Send aria-hidden="true" className="size-4 rtl:-scale-x-100" />
        {busy ? copy.sending : copy.sendPrompt}
      </Button>
    </form>
  );
}
