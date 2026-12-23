export interface PictureProps {
  readonly src: string;
  readonly alt: string;
  readonly loading?: "eager" | "lazy";
  readonly fetchPriority?: "high" | "low" | "auto";
  readonly decoding?: "async" | "sync" | "auto";
  readonly widths?: readonly number[];
  readonly sizes?: string;
  readonly formats?: readonly string[];
}

/** React replacement for Astro's `<Picture>` while preserving the single source image. */
export function Picture(props: PictureProps) {
  return (
    <img
      src={props.src}
      alt={props.alt}
      loading={props.loading}
      fetchPriority={props.fetchPriority}
      decoding={props.decoding}
    />
  );
}
