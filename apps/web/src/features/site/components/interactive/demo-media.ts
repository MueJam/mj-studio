import type { DemoClipId } from "../../data/demo";

export const DEMO_MEDIA: Record<DemoClipId, { webm: string; poster: string }> = {
  bloom: { webm: "/assets/video/bloom.webm", poster: "/assets/video/bloom-poster.webp" },
  tide: { webm: "/assets/video/tide.webm", poster: "/assets/video/tide-poster.webp" },
  city: { webm: "/assets/video/city.webm", poster: "/assets/video/city-poster.webp" },
};
