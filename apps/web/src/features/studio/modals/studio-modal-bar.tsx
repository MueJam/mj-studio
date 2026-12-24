import { lazy, Suspense, useState } from "react";

const LazyTemplateSaveModal = lazy(() => import("./template-save-modal"));
const LazyYouTubePublishModal = lazy(() => import("./youtube-publish-modal"));
const LazyCreditsModal = lazy(() => import("./credits-modal"));

export type StudioModalId = "template" | "youtube" | "credits";

export interface StudioModalBarProps {
  readonly projectTitle: string;
  readonly projectId: string;
  readonly onNavigateBilling?: () => void;
  readonly onAnnounce: (message: string) => void;
}

export function StudioModalBar(p: StudioModalBarProps) {
  const [openModal, setOpenModal] = useState<StudioModalId | null>(null);
  const close = () => setOpenModal(null);

  return (
    <>
      <div
        className="studio-modal-bar"
        role="toolbar"
        aria-label="Studio dialogs"
        data-testid="studio-modal-actions"
      >
        <button
          type="button"
          className="studio-panel-btn"
          data-testid="open-template-modal"
          onClick={() => setOpenModal("template")}
        >
          Template
        </button>
        <button
          type="button"
          className="studio-panel-btn"
          data-testid="open-youtube-modal"
          onClick={() => setOpenModal("youtube")}
        >
          YouTube
        </button>
        <button
          type="button"
          className="studio-panel-btn"
          data-testid="open-credits-modal"
          onClick={() => setOpenModal("credits")}
        >
          Credits
        </button>
      </div>
      {openModal === "template" ? (
        <Suspense fallback={null}>
          <LazyTemplateSaveModal
            projectTitle={p.projectTitle}
            projectId={p.projectId}
            onAnnounce={p.onAnnounce}
            onClose={close}
          />
        </Suspense>
      ) : null}
      {openModal === "youtube" ? (
        <Suspense fallback={null}>
          <LazyYouTubePublishModal
            projectTitle={p.projectTitle}
            projectId={p.projectId}
            onAnnounce={p.onAnnounce}
            onClose={close}
          />
        </Suspense>
      ) : null}
      {openModal === "credits" ? (
        <Suspense fallback={null}>
          <LazyCreditsModal
            {...(p.onNavigateBilling !== undefined
              ? { onNavigateBilling: p.onNavigateBilling }
              : {})}
            onClose={close}
          />
        </Suspense>
      ) : null}
    </>
  );
}
