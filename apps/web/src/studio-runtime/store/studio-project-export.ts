export interface ProjectJsonSource {
  exportProjectJson(): Promise<string>;
}

export function projectExportFileName(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${slug || "muejam-project"}.muejam.json`;
}

export async function downloadProjectJson(source: ProjectJsonSource, title: string): Promise<void> {
  const blob = new Blob([await source.exportProjectJson()], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = projectExportFileName(title);
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
