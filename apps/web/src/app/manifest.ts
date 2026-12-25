import type { MetadataRoute } from "next";
import { buildManifestConfig } from "../lib/seo";

export default function manifest(): MetadataRoute.Manifest {
  return buildManifestConfig();
}
