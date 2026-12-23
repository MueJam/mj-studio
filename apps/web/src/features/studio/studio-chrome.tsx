import { SiteStudioFoot } from "./studio-foot";

export interface StudioChromeProps {
  readonly dragging: boolean;
  readonly announcement: string;
}

export default function StudioChrome({ dragging, announcement }: StudioChromeProps) {
  return (
    <>
      {dragging && (
        <div className="studio__drop-overlay" aria-hidden="true">
          <span>Drop media to import</span>
        </div>
      )}
      <SiteStudioFoot />
      <div className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
    </>
  );
}
