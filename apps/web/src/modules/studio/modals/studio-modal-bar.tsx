"use client";

import { lazy, Suspense, useRef, useState } from "react";
import { Button } from "../../../components/ui/button";
import { useStudioCopy } from "../chrome/copy";

const LazyTemplateSaveModal = lazy(() => import("./template-save-modal"));
const LazyYouTubePublishModal = lazy(() => import("./youtube-publish-modal"));
const LazyCreditsModal = lazy(() => import("./credits-modal"));

export type StudioBarModalId = "template" | "youtube" | "credits";

export interface StudioModalBarProps {
  readonly projectTitle: string;
  readonly projectId: string;
  readonly onNavigateBilling?: () => void;
  readonly onAnnounce: (message: string) => void;
}

export function StudioModalBar({
  projectTitle,
  projectId,
  onNavigateBilling,
  onAnnounce,
}: StudioModalBarProps) {
  const copy = useStudioCopy();
  const [openModal, setOpenModal] = useState<StudioBarModalId | null>(null);
  const [mounted, setMounted] = useState<ReadonlySet<StudioBarModalId>>(() => new Set());
  const openerRef = useRef<HTMLElement | null>(null);

  const open = (id: StudioBarModalId) => {
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setMounted((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
    setOpenModal(id);
  };
  const close = () => {
    setOpenModal(null);
    queueMicrotask(() => openerRef.current?.focus());
  };

  const softBtn =
    "min-h-9 rounded-full border-transparent bg-transparent px-3 text-small font-semibold text-ink-muted hover:border-border-subtle hover:bg-paper-deep hover:text-ink";

  return (
    <>
      <div className="flex shrink-0 items-center gap-1" data-testid="studio-modal-actions">
        <Button
          type="button"
          variant="ghost"
          className={softBtn}
          data-testid="open-template-modal"
          onClick={() => open("template")}
        >
          {copy.topbar.template}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className={softBtn}
          data-testid="open-youtube-modal"
          onClick={() => open("youtube")}
        >
          {copy.topbar.youtube}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className={softBtn}
          data-testid="open-credits-modal"
          onClick={() => open("credits")}
        >
          {copy.topbar.credits}
        </Button>
      </div>
      {mounted.has("template") ? (
        <Suspense fallback={null}>
          <LazyTemplateSaveModal
            open={openModal === "template"}
            projectTitle={projectTitle}
            onAnnounce={onAnnounce}
            onClose={close}
          />
        </Suspense>
      ) : null}
      {mounted.has("youtube") ? (
        <Suspense fallback={null}>
          <LazyYouTubePublishModal
            open={openModal === "youtube"}
            projectTitle={projectTitle}
            projectId={projectId}
            onClose={close}
          />
        </Suspense>
      ) : null}
      {mounted.has("credits") ? (
        <Suspense fallback={null}>
          <LazyCreditsModal
            open={openModal === "credits"}
            {...(onNavigateBilling !== undefined ? { onNavigateBilling } : {})}
            onClose={close}
          />
        </Suspense>
      ) : null}
    </>
  );
}
