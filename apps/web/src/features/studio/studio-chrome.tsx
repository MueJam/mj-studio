export interface StudioChromeProps {
  readonly dragging: boolean;
  readonly announcement: string;
}

export default function StudioChrome({ dragging, announcement }: StudioChromeProps) {
  return (
    <>
      {dragging && (
        <div className="studio__drop-overlay" aria-hidden="true">
          <span className="studio__drop-card">
            <strong>Drop to import</strong>
            <small>Video, audio and images stay on this device.</small>
          </span>
        </div>
      )}
      <div className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
    </>
  );
}
