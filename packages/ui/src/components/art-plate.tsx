import { cx } from "../cx";

export type ArtPlateShape = "arch" | "rounded" | "portrait" | "landscape" | "square";
export type ArtPlateTone = "light" | "dark";

export interface ArtPlateProps {
  readonly src: string;
  readonly alt: string;
  readonly shape?: ArtPlateShape;
  readonly caption?: string;
  readonly index?: string;
  readonly sizes?: string;
  readonly priority?: boolean;
  readonly frame?: boolean;
  readonly tone?: ArtPlateTone;
  readonly className?: string;
}

export function ArtPlate({
  src,
  alt,
  shape = "rounded",
  caption,
  index,
  priority = false,
  frame = true,
  tone = "light",
  className,
}: ArtPlateProps) {
  const plateClass = cx([
    "art-plate",
    `art-plate--${shape}`,
    `art-plate--${tone}`,
    { "art-plate--framed": frame },
    className ?? "",
  ]);
  return (
    <figure className={plateClass}>
      <div className="art-plate__frame">
        <picture>
          <img
            src={src}
            alt={alt}
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : "low"}
            decoding="async"
          />
        </picture>
      </div>
      {(caption !== undefined || index !== undefined) && (
        <figcaption className="art-plate__caption">
          {index !== undefined && <span className="art-plate__index">{index}</span>}
          {caption !== undefined && <span>{caption}</span>}
        </figcaption>
      )}
    </figure>
  );
}

export default ArtPlate;
