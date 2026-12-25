import { cx } from "../../lib/cx";
import {
  BRAND_LOCKUP_ASSETS,
  BRAND_WORDMARK_ASSETS,
  type BrandLockupVariant,
  type BrandWordmarkSize,
  type BrandWordmarkTone,
} from "./brand-assets";

const WORDMARK_SIZE_CLASSES: Readonly<Record<BrandWordmarkSize, string>> = {
  sm: "h-5 w-auto",
  md: "h-7 w-auto",
  lg: "h-9 w-auto",
};

const LOCKUP_SIZE_CLASSES: Readonly<Record<BrandWordmarkSize, string>> = {
  sm: "h-7 w-auto",
  md: "h-9 w-auto",
  lg: "h-12 w-auto",
};

export interface BrandWordmarkProps {
  readonly tone?: BrandWordmarkTone;
  readonly size?: BrandWordmarkSize;
  /** Accessible name when the wordmark stands alone. Leave undefined when wrapped in a named link. */
  readonly label?: string;
  readonly className?: string;
}

export function BrandWordmark({
  tone = "dark",
  size = "md",
  label,
  className,
}: BrandWordmarkProps) {
  const asset = BRAND_WORDMARK_ASSETS[tone];
  const isDecorative = label === undefined || label.trim().length === 0;
  return (
    <img
      src={asset.src}
      width={asset.width}
      height={asset.height}
      alt={isDecorative ? "" : label}
      aria-hidden={isDecorative ? true : undefined}
      decoding="async"
      className={cx("block shrink-0 select-none", WORDMARK_SIZE_CLASSES[size], className)}
    />
  );
}

export interface BrandLockupProps {
  readonly variant?: BrandLockupVariant;
  readonly size?: BrandWordmarkSize;
  /** Accessible name when the lockup stands alone. Leave undefined when wrapped in a named link. */
  readonly label?: string;
  readonly className?: string;
}

export function BrandLockup({
  variant = "color",
  size = "md",
  label,
  className,
}: BrandLockupProps) {
  const asset = BRAND_LOCKUP_ASSETS[variant];
  const isDecorative = label === undefined || label.trim().length === 0;
  return (
    <img
      src={asset.src}
      width={asset.width}
      height={asset.height}
      alt={isDecorative ? "" : label}
      aria-hidden={isDecorative ? true : undefined}
      decoding="async"
      className={cx("block shrink-0 select-none", LOCKUP_SIZE_CLASSES[size], className)}
    />
  );
}
