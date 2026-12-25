"use client";

import Link from "next/link";
import { AuthNotice } from "./auth-notice";

const LINK_CLS =
  "mj-focus-ring inline-flex min-h-11 items-center text-small font-semibold text-iris underline-offset-4 hover:underline";

export function ResetStateCard({
  title,
  tone,
  message,
  testId,
  href,
  linkLabel,
  focusOnMount = false,
}: {
  readonly title: string;
  readonly tone: "error" | "success";
  readonly message: string;
  readonly testId: string;
  readonly href: string;
  readonly linkLabel: string;
  readonly focusOnMount?: boolean;
}) {
  return (
    <div className="flex w-full flex-col gap-5 border-2 border-border bg-paper-raised p-6 sm:p-8">
      <h1 className="m-0 text-h2 font-bold text-ink">{title}</h1>
      <AuthNotice tone={tone} message={message} testId={testId} focusOnMount={focusOnMount} />
      <Link href={href} className={LINK_CLS}>
        {linkLabel}
      </Link>
    </div>
  );
}
