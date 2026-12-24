import { useState } from "react";

export interface BrandKitLogoUploaderProps {
  readonly kitId: string;
  readonly onUpload: (
    kitId: string,
    bytes: Uint8Array,
    mimeType: string,
  ) => Promise<
    { readonly ok: true; readonly logoUrl: string } | { readonly ok: false; readonly error: string }
  >;
}

export function BrandKitLogoUploader({ kitId, onUpload }: BrandKitLogoUploaderProps) {
  const [status, setStatus] = useState<string | null>(null);

  async function handleFile(file: File | undefined) {
    if (file === undefined) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const res = await onUpload(kitId, bytes, file.type);
    setStatus(res.ok ? "Logo uploaded." : res.error);
  }

  return (
    <div className="mjs-app__row">
      <label className="btn btn--secondary">
        Upload PNG/WebP Logo
        <input
          type="file"
          accept="image/png,image/webp"
          hidden
          data-testid={`brand-logo-input-${kitId}`}
          onChange={(e) => void handleFile(e.target.files?.[0])}
        />
      </label>
      {status !== null ? <span className="mjs-app__muted">{status}</span> : null}
    </div>
  );
}
