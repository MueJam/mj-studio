export interface TemplateSummary {
  readonly id: string;
  readonly name: string;
  readonly category: string;
}

function parseTemplateSummary(entry: unknown): TemplateSummary | null {
  if (typeof entry !== "object" || entry === null) return null;
  const row = entry as Record<string, unknown>;
  const id = typeof row.id === "string" ? row.id : "";
  const name = typeof row.name === "string" ? row.name : "";
  if (id.length === 0 || name.length === 0) return null;
  const category = typeof row.category === "string" ? row.category : "general";
  return { id, name, category };
}

export function readTemplateList(payload: unknown): readonly TemplateSummary[] {
  if (typeof payload !== "object" || payload === null) return [];
  const raw = (payload as Record<string, unknown>).templates;
  if (!Array.isArray(raw)) return [];
  return raw.map(parseTemplateSummary).filter((item): item is TemplateSummary => item !== null);
}

export async function submitTemplateRequest(params: {
  readonly isReplace: boolean;
  readonly targetId: string;
  readonly name: string;
  readonly category: string;
  readonly projectId: string;
}): Promise<string> {
  const url = params.isReplace
    ? `/api/templates/${encodeURIComponent(params.targetId)}`
    : "/api/templates";
  const res = await fetch(url, {
    method: params.isReplace ? "PATCH" : "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: params.name,
      category: params.category,
      projectId: params.projectId,
    }),
  });
  if (!res.ok) return `Could not save template (HTTP ${res.status}).`;
  return params.isReplace
    ? `Updated template "${params.name}".`
    : `Saved template "${params.name}".`;
}
