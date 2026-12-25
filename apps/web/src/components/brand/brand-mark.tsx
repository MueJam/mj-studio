import { cx } from "../../lib/cx";
import { BRAND_MARK_ASSETS, type BrandMarkSize, type BrandMarkVariant } from "./brand-assets";

const MARK_SIZE_CLASSES: Readonly<Record<BrandMarkSize, string>> = {
  sm: "h-6 w-auto",
  md: "h-8 w-auto",
  lg: "h-11 w-auto",
};

export interface BrandMarkProps {
  readonly variant?: BrandMarkVariant;
  readonly size?: BrandMarkSize;
  /** Accessible name when the mark stands alone. Leave undefined for decorative use beside text. */
  readonly label?: string;
  readonly className?: string;
}

export function BrandMark({ variant = "color", size = "md", label, className }: BrandMarkProps) {
  const asset = BRAND_MARK_ASSETS[variant];
  const isDecorative = label === undefined || label.trim().length === 0;
  return (
    <img
      src={asset.src}
      width={asset.width}
      height={asset.height}
      alt={isDecorative ? "" : label}
      aria-hidden={isDecorative ? true : undefined}
      decoding="async"
      className={cx("block shrink-0 select-none", MARK_SIZE_CLASSES[size], className)}
    />
  );
}
