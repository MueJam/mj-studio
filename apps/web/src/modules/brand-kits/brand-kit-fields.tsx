"use client";

import { Field, Input, Select } from "../../components/ui/field";
import type { BrandKitsCopy } from "./brand-kits-copy";
import { CAPTION_PRESET_OPTIONS, FONT_FAMILY_OPTIONS } from "./palette-presets";
import type { useBrandKitDraft } from "./use-brand-kit-draft";

export interface BrandKitFieldsProps {
  readonly draft: ReturnType<typeof useBrandKitDraft>;
  readonly copy: BrandKitsCopy;
}

export function BrandKitFields({ draft: d, copy }: BrandKitFieldsProps) {
  return (
    <>
      <Field label={copy.nameLabel}>
        <Input
          value={d.name}
          onChange={(e) => d.setName(e.target.value)}
          maxLength={120}
          required
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={copy.fontLabel}>
          <Select value={d.font} onChange={(e) => d.setFont(e.target.value)}>
            {FONT_FAMILY_OPTIONS.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={copy.captionPresetLabel}>
          <Select value={d.caption} onChange={(e) => d.setCaption(e.target.value)}>
            {CAPTION_PRESET_OPTIONS.map((p) => (
              <option key={p} value={p}>
                {copy.captionPresets[p] ?? p}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={copy.primaryColorLabel}>
          <Input dir="ltr" value={d.primary} onChange={(e) => d.setPrimary(e.target.value)} />
        </Field>
        <Field label={copy.accentColorLabel}>
          <Input dir="ltr" value={d.accent} onChange={(e) => d.setAccent(e.target.value)} />
        </Field>
        <Field label={copy.backgroundColorLabel}>
          <Input dir="ltr" value={d.bg} onChange={(e) => d.setBg(e.target.value)} />
        </Field>
      </div>
    </>
  );
}
