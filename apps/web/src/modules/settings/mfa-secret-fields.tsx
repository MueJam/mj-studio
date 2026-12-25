"use client";

import { Button } from "../../components/ui/button";
import { Field, Input } from "../../components/ui/field";
import type { MfaEnrollDto } from "./settings-api";
import type { SettingsCopy } from "./settings-copy";

export interface MfaSecretFieldsProps {
  readonly data: MfaEnrollDto;
  readonly copy: SettingsCopy;
  readonly copiedKey: "secret" | "uri" | null;
  readonly code: string;
  readonly busy: boolean;
  readonly onCopy: (kind: "secret" | "uri", value: string) => void;
  readonly onCodeChange: (v: string) => void;
  readonly onVerify: (e: React.FormEvent) => void;
}

export function MfaSecretFields({
  data,
  copy,
  copiedKey,
  code,
  busy,
  onCopy,
  onCodeChange,
  onVerify,
}: MfaSecretFieldsProps) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <p className="text-label font-semibold text-ink">{copy.mfaSecretLabel}</p>
        <div className="flex flex-wrap items-center gap-2">
          <code
            dir="ltr"
            className="border border-border bg-paper px-2 py-1 font-mono text-small text-ink"
          >
            {data.secretBase32}
          </code>
          <Button
            type="button"
            variant="secondary"
            onClick={() => onCopy("secret", data.secretBase32)}
          >
            {copiedKey === "secret" ? copy.mfaCopied : copy.mfaCopySecret}
          </Button>
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <p className="text-label font-semibold text-ink">{copy.mfaUriLabel}</p>
        <div className="flex flex-wrap items-center gap-2">
          <code
            dir="ltr"
            className="max-w-full truncate border border-border bg-paper px-2 py-1 font-mono text-label text-ink"
          >
            {data.otpauthUri}
          </code>
          <Button type="button" variant="secondary" onClick={() => onCopy("uri", data.otpauthUri)}>
            {copiedKey === "uri" ? copy.mfaCopied : copy.mfaCopyUri}
          </Button>
        </div>
      </div>
      <form onSubmit={onVerify} className="flex flex-wrap items-end gap-2">
        <Field label={copy.mfaCodeLabel}>
          <Input
            dir="ltr"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => onCodeChange(e.target.value)}
            required
          />
        </Field>
        <Button type="submit" variant="primary" disabled={busy}>
          {copy.mfaVerifyBtn}
        </Button>
      </form>
    </div>
  );
}
