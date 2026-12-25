"use client";

import { useEffect, useState } from "react";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Notice } from "../../components/ui/notice";
import { MfaSecretFields } from "./mfa-secret-fields";
import { enrollTotpMfa, type MfaEnrollDto, verifyTotpMfa } from "./settings-api";
import type { SettingsCopy } from "./settings-copy";

export interface MfaEnrollmentPanelProps {
  readonly initialEnabled: boolean;
  readonly copy: SettingsCopy;
}

function mfaVerifyErrorNotice(
  res: { readonly status: number; readonly unavailable: boolean },
  copy: SettingsCopy,
): { readonly tone: "warning" | "error"; readonly text: string } {
  if (res.unavailable) return { tone: "warning", text: copy.mfaUnavailable };
  if (res.status >= 500 || res.status === 0) return { tone: "error", text: copy.genericError };
  return { tone: "error", text: copy.mfaInvalidCode };
}

/** TOTP enrollment panel clearing secret material from state on verify or unmount. */
export function MfaEnrollmentPanel({ initialEnabled, copy }: MfaEnrollmentPanelProps) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [enrollData, setEnrollData] = useState<MfaEnrollDto | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<"secret" | "uri" | null>(null);
  const [msg, setMsg] = useState<{
    readonly tone: "success" | "error" | "warning";
    readonly text: string;
  } | null>(null);

  useEffect(() => {
    setEnabled(initialEnabled);
  }, [initialEnabled]);
  useEffect(() => () => setEnrollData(null), []);

  async function handleEnroll(): Promise<void> {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    const res = await enrollTotpMfa();
    setBusy(false);
    if (!res.ok) {
      setMsg({
        tone: res.unavailable ? "warning" : "error",
        text: res.unavailable ? copy.mfaUnavailable : copy.genericError,
      });
      return;
    }
    setEnrollData(res.data);
  }

  async function handleVerify(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (busy) return;
    if (!/^\d{6}$/.test(code.trim())) {
      setMsg({ tone: "error", text: copy.mfaInvalidCode });
      return;
    }
    setBusy(true);
    setMsg(null);
    const res = await verifyTotpMfa(code.trim());
    setBusy(false);
    if (!res.ok) {
      setMsg(mfaVerifyErrorNotice(res, copy));
      return;
    }
    setEnrollData(null);
    setCode("");
    setEnabled(true);
    setMsg({ tone: "success", text: copy.mfaVerified });
  }

  async function handleCopy(kind: "secret" | "uri", val: string): Promise<void> {
    if (typeof navigator === "undefined" || navigator.clipboard?.writeText === undefined) {
      setMsg({ tone: "error", text: copy.genericError });
      return;
    }
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(kind);
    } catch {
      setMsg({ tone: "error", text: copy.genericError });
    }
  }

  return (
    <div
      className="flex flex-col gap-3 border-2 border-border bg-paper-raised p-4"
      data-testid="mfa-enrollment-panel"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-h3 font-semibold text-ink">{copy.mfaTitle}</h2>
        <Badge tone={enabled ? "success" : "warning"}>
          {enabled ? copy.mfaEnabledBadge : copy.mfaDisabledBadge}
        </Badge>
      </div>
      {!enabled && enrollData === null ? (
        <div>
          <Button
            type="button"
            variant="primary"
            disabled={busy}
            onClick={() => void handleEnroll()}
          >
            {copy.mfaEnrollBtn}
          </Button>
        </div>
      ) : null}
      {enrollData !== null ? (
        <MfaSecretFields
          data={enrollData}
          copy={copy}
          copiedKey={copiedKey}
          code={code}
          busy={busy}
          onCopy={(kind, val) => {
            void handleCopy(kind, val);
          }}
          onCodeChange={setCode}
          onVerify={(e) => void handleVerify(e)}
        />
      ) : null}
      {enabled ? (
        <div className="flex flex-col gap-2">
          <Notice tone="warning">{copy.mfaDisableUnavailable}</Notice>
          <div>
            <Button type="button" variant="danger" disabled>
              {copy.mfaDisableBtn}
            </Button>
          </div>
        </div>
      ) : null}
      {msg !== null ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
    </div>
  );
}
