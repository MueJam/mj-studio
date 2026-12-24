import type { DeltaBundle } from "@muejam/sdk";
import { useState } from "react";
import { MAX_DIFF_BUNDLE_BYTES } from "./spend-summary";

export interface DiffJsonInputProps {
  readonly onLoadBundle: (bundle: DeltaBundle) => void;
}

export function DiffJsonInput({ onLoadBundle }: DiffJsonInputProps) {
  const [raw, setRaw] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleLoad = (): void => {
    setError(null);
    if (new TextEncoder().encode(raw).byteLength > MAX_DIFF_BUNDLE_BYTES) {
      setError(`DeltaBundle JSON exceeds ${MAX_DIFF_BUNDLE_BYTES} bytes.`);
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      setError("Invalid JSON syntax.");
      return;
    }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      setError("DeltaBundle must be a JSON object.");
      return;
    }
    const obj = parsed as Record<string, unknown>;
    if (!Array.isArray(obj.transactions) || !Array.isArray(obj.generateIntents)) {
      setError("DeltaBundle must include transactions and generateIntents arrays.");
      return;
    }
    onLoadBundle(parsed as DeltaBundle);
  };

  return (
    <details className="studio-insp-details studio-diff__json">
      <summary>Paste DeltaBundle JSON (&lt;= 256 KiB)</summary>
      <div className="studio-insp-section">
        <textarea
          value={raw}
          placeholder="Paste a DeltaBundle JSON payload…"
          aria-label="DeltaBundle JSON"
          data-testid="diff-json-textarea"
          onChange={(e) => setRaw(e.target.value)}
        />
        {error !== null ? (
          <p className="studio-diff__alert" role="alert" data-testid="diff-json-error">
            {error}
          </p>
        ) : null}
        <button
          type="button"
          className="studio-recipes__btn"
          data-testid="diff-json-load"
          onClick={handleLoad}
        >
          Preview JSON
        </button>
      </div>
    </details>
  );
}
