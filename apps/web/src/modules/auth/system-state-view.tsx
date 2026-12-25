import { CircleAlert, Inbox } from "lucide-react";
import { Button } from "../../components/ui/button";
import { TONE_CLASSES } from "../../components/ui/styles";
import type { Locale } from "../../lib/locale";
import { getAuthCopy } from "./auth-copy";

export type SystemStateKind =
  | "not-found"
  | "unauthorized"
  | "forbidden"
  | "method-not-allowed"
  | "error";

export interface SystemStateViewProps {
  readonly locale: Locale;
  readonly kind: SystemStateKind;
  readonly onRetry?: () => void;
  readonly signInHref?: string;
  readonly showStudioLink?: boolean;
  readonly testId?: string;
}

const PRIMARY_LINK_CLS =
  "mj-focus-ring inline-flex min-h-11 items-center border-2 border-border bg-iris px-5 text-base font-semibold text-on-iris hover:bg-iris-pressed";
const SECONDARY_LINK_CLS =
  "mj-focus-ring inline-flex min-h-11 items-center border-2 border-border bg-paper-raised px-5 text-base font-semibold text-ink hover:bg-paper-deep";

function resolveSystemContent(copy: ReturnType<typeof getAuthCopy>, kind: SystemStateKind) {
  return {
    "not-found": { title: copy.notFoundTitle, body: copy.notFoundBody, urgent: false },
    unauthorized: { title: copy.unauthorizedTitle, body: copy.unauthorizedBody, urgent: false },
    forbidden: { title: copy.forbiddenTitle, body: copy.forbiddenBody, urgent: true },
    "method-not-allowed": {
      title: copy.methodNotAllowedTitle,
      body: copy.methodNotAllowedBody,
      urgent: true,
    },
    error: { title: copy.errorTitle, body: copy.errorBody, urgent: true },
  }[kind];
}

function SystemActions({
  locale,
  kind,
  copy,
  onRetry,
  signInHref,
  showStudioLink,
}: {
  readonly locale: Locale;
  readonly kind: SystemStateKind;
  readonly copy: ReturnType<typeof getAuthCopy>;
  readonly onRetry: (() => void) | undefined;
  readonly signInHref: string | undefined;
  readonly showStudioLink: boolean;
}) {
  const homeIsSecondary = kind === "unauthorized" || (kind === "error" && onRetry !== undefined);
  return (
    <div className="flex flex-wrap gap-3 pt-1">
      {kind === "error" && onRetry !== undefined ? (
        <Button type="button" variant="primary" onClick={onRetry}>
          {copy.retryLabel}
        </Button>
      ) : null}
      {kind === "unauthorized" ? (
        <a href={signInHref ?? `/${locale}/sign-in`} className={PRIMARY_LINK_CLS}>
          {copy.signInLink}
        </a>
      ) : null}
      <a href={`/${locale}`} className={homeIsSecondary ? SECONDARY_LINK_CLS : PRIMARY_LINK_CLS}>
        {copy.backHome}
      </a>
      {showStudioLink ? (
        <a href={`/${locale}/studio`} className={SECONDARY_LINK_CLS}>
          {copy.openStudio}
        </a>
      ) : null}
    </div>
  );
}

export function SystemStateView({
  locale,
  kind,
  onRetry,
  signInHref,
  showStudioLink = false,
  testId,
}: SystemStateViewProps) {
  const copy = getAuthCopy(locale);
  const resolved = resolveSystemContent(copy, kind);
  const Icon = resolved.urgent ? CircleAlert : Inbox;

  return (
    <section
      role={resolved.urgent ? "alert" : "status"}
      data-testid={testId}
      className={`flex w-full flex-col items-start gap-4 border-2 p-6 text-start ${TONE_CLASSES[resolved.urgent ? "error" : "info"]}`}
    >
      <Icon aria-hidden="true" className="size-6 shrink-0" />
      <div className="flex flex-col gap-1.5">
        <h1 className="m-0 text-h2 font-bold">{resolved.title}</h1>
        <p className="m-0 max-w-prose text-body">{resolved.body}</p>
      </div>
      <SystemActions
        locale={locale}
        kind={kind}
        copy={copy}
        onRetry={onRetry}
        signInHref={signInHref}
        showStudioLink={showStudioLink}
      />
    </section>
  );
}
