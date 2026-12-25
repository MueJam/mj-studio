"use client";

import { useEffect, useRef } from "react";
import { Notice } from "../../components/ui";
import type { Tone } from "../../components/ui/styles";

export interface AuthNoticeProps {
  readonly tone: Tone;
  readonly title?: string;
  readonly message: string;
  readonly testId?: string;
  readonly focusOnMount?: boolean;
}

export function AuthNotice({
  tone,
  title,
  message,
  testId,
  focusOnMount = false,
}: AuthNoticeProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (focusOnMount) ref.current?.focus();
  }, [focusOnMount]);

  return (
    <div ref={ref} tabIndex={-1} className="mj-focus-ring outline-none">
      <Notice tone={tone} title={title}>
        <span data-testid={testId}>{message}</span>
      </Notice>
    </div>
  );
}
