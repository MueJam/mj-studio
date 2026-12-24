import type { BrandKit } from "@muejam/sdk";
import { useEffect, useMemo, useState } from "react";
import { createBrandKitClient } from "./brand-kit-client";
import { BrandKitForm } from "./brand-kit-form";
import { BrandKitLogoUploader } from "./brand-kit-logo-uploader";
import { BrandSwatch } from "./brand-swatch";

export interface BrandKitManagerProps {
  readonly onApply?: (kit: BrandKit) => void;
}

export function BrandKitManager({ onApply }: BrandKitManagerProps) {
  const client = useMemo(() => createBrandKitClient(), []);
  const [kits, setKits] = useState<readonly BrandKit[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void client.list().then((items) => {
      if (active) setKits(items);
    });
    return () => {
      active = false;
    };
  }, [client]);

  return (
    <section data-testid="brand-kit-manager">
      <div className="mjs-app__header">
        <h1>Brand Kits</h1>
      </div>
      {notice !== null ? <p className="mjs-app__notice">{notice}</p> : null}
      <BrandKitForm
        onCreate={async (kit) => {
          const res = await client.create(kit);
          if (res.ok) {
            setKits((prev) => [res.kit, ...prev.filter((k) => k.id !== res.kit.id)]);
            setNotice(`Saved "${res.kit.name}".`);
          }
          return res;
        }}
      />
      <div className="mjs-app__grid">
        {kits.map((kit) => (
          <article key={kit.id} className="mjs-app__card">
            <h2>{kit.name}</h2>
            <div className="mjs-app__row">
              <BrandSwatch hex={kit.palette.primaryHex} label="Primary" />
              <BrandSwatch hex={kit.palette.accentHex} label="Accent" />
              <span className="mjs-app__muted">
                {kit.fonts.captionFamily} · {kit.captionPreset.fontSizePx}px
              </span>
            </div>
            <BrandKitLogoUploader kitId={kit.id} onUpload={client.uploadLogo} />
            <div className="mjs-app__row">
              {onApply !== undefined ? (
                <button type="button" className="btn btn--primary" onClick={() => onApply(kit)}>
                  Apply in Studio
                </button>
              ) : null}
              <button
                type="button"
                className="btn btn--secondary"
                onClick={async () => {
                  await client.remove(kit.id);
                  setKits((prev) => prev.filter((k) => k.id !== kit.id));
                }}
              >
                Delete
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
