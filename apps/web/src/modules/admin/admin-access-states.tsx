import type { ReactNode } from "react";
import { PermissionState } from "../../components/patterns/permission-state";
import { ErrorState, OfflineState } from "../../components/ui/state-messages";
import { getDictionary } from "../../lib/i18n";
import type { Locale } from "../../lib/locale";
import {
  hasAdminRole,
  requireAdminMfaViewer,
  type WorkspaceSessionResult,
} from "../account/shell/session-guard";
import type { AdminCopy } from "./admin-copy";

function renderUnavailableBody(
  locale: Locale,
  copy: AdminCopy,
  reason: "timeout" | "network" | "http_error" | "invalid_payload" | "unconfigured",
): ReactNode {
  const dict = getDictionary(locale);
  const isOffline = reason === "timeout" || reason === "network";
  const title = isOffline ? dict.system.offlineTitle : dict.system.errorTitle;
  const description = isOffline ? dict.system.offlineBody : dict.system.errorBody;
  const action = (
    <a
      href={`/${locale}/admin/payments`}
      className="mj-focus-ring inline-flex min-h-11 items-center border-2 border-border bg-paper-raised px-4 text-small font-semibold text-ink hover:bg-paper-deep"
    >
      {copy.refreshLabel}
    </a>
  );
  return (
    <>
      <h1 className="sr-only">{title}</h1>
      {isOffline ? (
        <OfflineState title={title} description={description} action={action} />
      ) : (
        <ErrorState title={title} description={description} action={action} />
      )}
    </>
  );
}

export function renderAdminGateBody(
  locale: Locale,
  copy: AdminCopy,
  session: Exclude<WorkspaceSessionResult, { readonly status: "unauthenticated" }>,
  children: ReactNode,
): ReactNode {
  if (session.status === "unavailable") {
    return renderUnavailableBody(locale, copy, session.reason);
  }
  if (requireAdminMfaViewer(session.viewer)) return children;
  const needsMfa = hasAdminRole(session.viewer);
  return (
    <PermissionState
      title={needsMfa ? copy.mfaRequiredTitle : copy.forbiddenTitle}
      description={needsMfa ? copy.mfaRequiredBody : copy.forbiddenBody}
      action={
        <div className="flex flex-wrap gap-3">
          {needsMfa ? (
            <a
              href={`/${locale}/settings/security`}
              data-testid="admin-mfa-security-link"
              className="mj-focus-ring inline-flex min-h-11 items-center border-2 border-border bg-iris px-4 text-small font-semibold text-on-iris hover:bg-iris-pressed"
            >
              {copy.securitySettings}
            </a>
          ) : null}
          <a
            href={`/${locale}/projects`}
            className="mj-focus-ring inline-flex min-h-11 items-center border-2 border-border bg-paper-raised px-4 text-small font-semibold text-ink hover:bg-paper-deep"
          >
            {copy.backToProjects}
          </a>
        </div>
      }
    />
  );
}
