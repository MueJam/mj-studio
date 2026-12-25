"use client";

import { Toast, ToastRegion } from "../../../components/ui/toast";
import styles from "../../../styles/studio/studio-layout.module.css";
import { useStudioCopy } from "./copy";
import type { StudioChromeToast } from "./use-studio-chrome-state";

export interface StudioNotificationsProps {
  readonly dragging: boolean;
  readonly announcement: string;
  readonly toast: StudioChromeToast | null;
  readonly onDismissToast: () => void;
}

export function StudioNotifications({
  dragging,
  announcement,
  toast,
  onDismissToast,
}: StudioNotificationsProps) {
  const copy = useStudioCopy();
  return (
    <>
      {dragging ? (
        <div className={styles.dropOverlay} aria-hidden="true">
          <div className={styles.dropCard}>
            <strong className="text-body font-semibold">{copy.chrome.dropTitle}</strong>
            <span className="text-small text-ink-muted">{copy.chrome.dropSubtitle}</span>
          </div>
        </div>
      ) : null}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
      {toast !== null ? (
        <div className={styles.toastWrap}>
          <ToastRegion label={copy.chrome.workspaceLabel}>
            <Toast
              tone={toast.tone}
              title={toast.message}
              dismissLabel={copy.chrome.dismissToast}
              onDismiss={onDismissToast}
            />
          </ToastRegion>
        </div>
      ) : null}
    </>
  );
}
