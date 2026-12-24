import { ALLOWED_FONT_IDS, type BrandKit } from "@muejam/sdk";
import { useState } from "react";
import { BrandSwatch } from "./brand-swatch";

export interface BrandKitFormProps {
  readonly onCreate: (
    kit: BrandKit,
  ) => Promise<{ readonly ok: true } | { readonly ok: false; readonly error: string }>;
}

export function BrandKitForm({ onCreate }: BrandKitFormProps) {
  const [name, setName] = useState("");
  const [primaryHex, setPrimaryHex] = useState("#4300DB");
  const [accentHex, setAccentHex] = useState("#FF5A1F");
  const [captionFont, setCaptionFont] = useState<string>(ALLOWED_FONT_IDS[0] ?? "Inter");
  const [fontSizePx, setFontSizePx] = useState(48);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const id =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `kit-${Date.now()}`;
    const kit: BrandKit = {
      id,
      ownerId: "local",
      name: name.trim(),
      palette: {
        primaryHex,
        secondaryHex: "#171411",
        accentHex,
        backgroundHex: "#F6F0E6",
        textHex: "#171411",
      },
      fonts: {
        headingFamily: captionFont,
        bodyFamily: "Inter",
        captionFamily: captionFont,
      },
      captionPreset: {
        fontFamily: captionFont,
        fontSizePx,
        colorHex: "#FFFFFF",
        strokeColorHex: "#111111",
        strokeWidthPx: 3,
        positionYNorm: 0.82,
        maxCharsPerLine: 28,
        animationPreset: "pop",
      },
    };
    const res = await onCreate(kit);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setName("");
  }

  return (
    <form className="mjs-app__form mjs-app__card" onSubmit={(e) => void handleSubmit(e)}>
      <h2>New Brand Kit</h2>
      {error !== null ? (
        <p className="mjs-app__error" role="alert">
          {error}
        </p>
      ) : null}
      <label className="mjs-app__field">
        <span>Name</span>
        <input
          type="text"
          required
          maxLength={120}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <div className="mjs-app__row">
        <BrandSwatch hex={primaryHex} label="Primary" />
        <input
          type="text"
          aria-label="Primary hex"
          value={primaryHex}
          onChange={(e) => setPrimaryHex(e.target.value)}
        />
        <BrandSwatch hex={accentHex} label="Accent" />
        <input
          type="text"
          aria-label="Accent hex"
          value={accentHex}
          onChange={(e) => setAccentHex(e.target.value)}
        />
      </div>
      <div className="mjs-app__row">
        <select
          aria-label="Caption font"
          value={captionFont}
          onChange={(e) => setCaptionFont(e.target.value)}
        >
          {ALLOWED_FONT_IDS.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>
        <input
          type="number"
          aria-label="Caption font size"
          min={12}
          max={160}
          value={fontSizePx}
          onChange={(e) => setFontSizePx(Number(e.target.value))}
        />
      </div>
      <button type="submit" className="btn btn--primary" data-testid="brand-kit-create">
        Save Brand Kit
      </button>
    </form>
  );
}
