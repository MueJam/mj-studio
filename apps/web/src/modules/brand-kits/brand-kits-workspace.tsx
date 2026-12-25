"use client";

import { Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../components/ui/button";
import { Notice } from "../../components/ui/notice";
import { Skeleton } from "../../components/ui/skeleton";
import type { Locale } from "../../lib/locale";
import { BrandKitEditor } from "./brand-kit-editor";
import { type BrandKitRecord, createBrandKit, listBrandKits } from "./brand-kits-api";
import { getBrandKitsCopy } from "./brand-kits-copy";
import { BrandKitsList } from "./brand-kits-list";
import {
  CAPTION_PRESET_OPTIONS,
  DEFAULT_PALETTE_PRESETS,
  FONT_FAMILY_OPTIONS,
} from "./palette-presets";

type LoadState = "loading" | "unavailable" | "error" | "ready";

export function BrandKitsWorkspace({ locale }: { readonly locale: Locale }) {
  const copy = getBrandKitsCopy(locale);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [kits, setKits] = useState<readonly BrandKitRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadState("loading");
    const res = await listBrandKits();
    if (res.status !== "ok") {
      setLoadState(res.status);
      return;
    }
    setKits(res.brandKits);
    setSelectedId((prev) =>
      prev !== null && res.brandKits.some((k) => k.id === prev)
        ? prev
        : (res.brandKits[0]?.id ?? null),
    );
    setLoadState("ready");
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate(): Promise<void> {
    if (creating) return;
    setCreating(true);
    setCreateError(null);
    const preset = DEFAULT_PALETTE_PRESETS[0] as (typeof DEFAULT_PALETTE_PRESETS)[number];
    const res = await createBrandKit({
      name: `${copy.newKit} ${kits.length + 1}`,
      fontsJson: { primary: FONT_FAMILY_OPTIONS[0] ?? "Cairo" },
      paletteJson: {
        primary: preset.primary,
        accent: preset.accent,
        background: preset.background,
      },
      captionPresetJson: { style: CAPTION_PRESET_OPTIONS[0] ?? "clean-bottom" },
    });
    setCreating(false);
    if (!res.ok) {
      setCreateError(res.unavailable ? copy.unavailableBody : copy.saveError);
      return;
    }
    setKits((prev) => [...prev, res.data]);
    setSelectedId(res.data.id);
  }

  const activeKit = kits.find((k) => k.id === selectedId) ?? kits[0] ?? null;

  return (
    <div className="flex flex-col gap-6" data-testid="brand-kits-workspace">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-h1 font-bold text-ink">{copy.title}</h1>
          <p className="text-body text-ink-muted">{copy.subtitle}</p>
        </div>
        {loadState === "ready" ? (
          <Button
            type="button"
            variant="primary"
            disabled={creating}
            onClick={() => void handleCreate()}
          >
            <span className="inline-flex items-center gap-2">
              <Plus aria-hidden="true" className="size-4" />
              <span>{copy.createKit}</span>
            </span>
          </Button>
        ) : null}
      </header>
      {createError !== null ? <Notice tone="error">{createError}</Notice> : null}
      {loadState === "loading" ? <Skeleton className="h-48 w-full" /> : null}
      {loadState === "unavailable" ? (
        <div data-testid="brand-kits-unavailable">
          <Notice tone="warning">
            <strong>{copy.unavailableTitle}</strong> — {copy.unavailableBody}
          </Notice>
        </div>
      ) : null}
      {loadState === "error" ? (
        <div className="flex flex-col gap-3">
          <Notice tone="error">{copy.loadError}</Notice>
          <div>
            <Button type="button" variant="secondary" onClick={() => void load()}>
              {copy.retry}
            </Button>
          </div>
        </div>
      ) : null}
      {loadState === "ready" && kits.length === 0 ? (
        <Notice tone="info">
          <strong>{copy.emptyTitle}</strong> — {copy.emptyBody}
        </Notice>
      ) : null}
      {loadState === "ready" && activeKit !== null ? (
        <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
          <BrandKitsList
            kits={kits}
            activeId={activeKit.id}
            ariaLabel={copy.kitsListLabel}
            onSelect={setSelectedId}
          />
          <BrandKitEditor
            key={activeKit.id}
            locale={locale}
            kit={activeKit}
            copy={copy}
            onUpdated={(next) => setKits((prev) => prev.map((k) => (k.id === next.id ? next : k)))}
            onDeleted={(id) => {
              const next = kits.filter((k) => k.id !== id);
              setKits(next);
              setSelectedId(next[0]?.id ?? null);
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
