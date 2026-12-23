import { cx } from "../cx";
import { MARK_SVG, WORDMARK_SVG } from "./brand-svg";

export interface LogoProps {
  readonly tone?: "ink" | "paper";
  readonly variant?: "full" | "mark";
  readonly className?: string;
}

export function Logo({ tone = "ink", variant = "full", className }: LogoProps) {
  return (
    <a
      href="/"
      className={cx(["logo", `logo--${tone}`, className ?? ""])}
      aria-label="Muejam Studio - home"
    >
      <span
        className="logo__mark"
        aria-hidden="true"
        dangerouslySetInnerHTML={{ __html: MARK_SVG }}
      />
      {variant === "full" && (
        <span
          className="logo__word"
          aria-hidden="true"
          dangerouslySetInnerHTML={{ __html: WORDMARK_SVG }}
        />
      )}
    </a>
  );
}

export default Logo;
