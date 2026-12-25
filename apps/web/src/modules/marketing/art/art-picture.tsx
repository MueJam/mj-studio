import { cx } from "../../../lib/cx";
import type { Locale } from "../../../lib/locale";

export type ArtClaimScope = "decorative" | "illustrative-only" | "live-edit";
export type ArtKind = "plate" | "illustration";
export type ArtAspect = "4/3" | "4/5" | "3/4" | "10/14" | "16/9" | "1/1";

export interface ArtDerivative {
  readonly src: string;
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
}

export interface ArtAssetEntry {
  readonly id: string;
  readonly kind: ArtKind;
  readonly claimScope: ArtClaimScope;
  readonly aspect: ArtAspect;
  readonly width: number;
  readonly height: number;
  readonly sizes: string;
  readonly avif: readonly ArtDerivative[];
  readonly webp: readonly ArtDerivative[];
  readonly fallbackSrc: string;
  readonly alt: Readonly<Record<Locale, string>>;
}

export interface ArtPictureProps {
  readonly asset: ArtAssetEntry;
  readonly locale: Locale;
  readonly sizes?: string;
  readonly priority?: boolean;
  readonly decorative?: boolean;
  readonly className?: string;
  readonly imgClassName?: string;
}

function buildSrcSet(derivatives: readonly ArtDerivative[]): string {
  return derivatives.map((item) => `${item.src} ${item.width}w`).join(", ");
}

export function ArtPicture({
  asset,
  locale,
  sizes,
  priority = false,
  decorative = false,
  className,
  imgClassName,
}: ArtPictureProps) {
  const resolvedSizes = sizes ?? asset.sizes;
  return (
    <picture className={cx("block", className)}>
      <source type="image/avif" srcSet={buildSrcSet(asset.avif)} sizes={resolvedSizes} />
      <source type="image/webp" srcSet={buildSrcSet(asset.webp)} sizes={resolvedSizes} />
      <img
        src={asset.fallbackSrc}
        width={asset.width}
        height={asset.height}
        sizes={resolvedSizes}
        alt={decorative ? "" : asset.alt[locale]}
        aria-hidden={decorative ? true : undefined}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : undefined}
        decoding="async"
        className={cx("block h-auto w-full object-cover", imgClassName)}
      />
    </picture>
  );
}
