import { z } from "zod";

export const MAX_TEMPLATE_SNAPSHOT_BYTES = 65_536;

export const TEMPLATE_CATEGORIES = [
  "video",
  "shorts",
  "podcast",
  "education",
  "marketing",
  "motion",
  "captions",
  "thumbnail",
  "general",
] as const;

export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];
export type TemplateScope = "all" | "mine" | "public";

const templateSchema = z.object({
  id: z.string().min(1),
  ownerId: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  category: z.enum(TEMPLATE_CATEGORIES),
  isPublic: z.boolean(),
  useCount: z.number().finite(),
  durationFlicks: z.number().finite(),
  widthPx: z.number().finite(),
  heightPx: z.number().finite(),
  fpsNum: z.number().finite(),
  fpsDen: z.number().finite(),
  snapshotJson: z.record(z.unknown()),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const listSchema = z.object({ templates: z.array(templateSchema) });
const singleSchema = z.object({ template: templateSchema });
const useSchema = z.object({
  template: templateSchema,
  projectPayload: z.object({
    sourceTemplateId: z.string().min(1),
    title: z.string().min(1),
    durationFlicks: z.number().finite(),
    widthPx: z.number().finite(),
    heightPx: z.number().finite(),
    fpsNum: z.number().finite(),
    fpsDen: z.number().finite(),
    snapshotJson: z.record(z.unknown()),
  }),
});

export type TemplateRecord = z.infer<typeof templateSchema>;
export type TemplateProjectSeed = z.infer<typeof useSchema>["projectPayload"];

export interface CreateTemplateInput {
  readonly name: string;
  readonly description: string;
  readonly category: TemplateCategory;
  readonly isPublic: boolean;
  readonly durationFlicks: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly fpsNum: number;
  readonly fpsDen: number;
  readonly snapshotJson: Readonly<Record<string, unknown>>;
}

export type TemplateFailure =
  | { readonly kind: "unauthenticated" }
  | { readonly kind: "unavailable" }
  | { readonly kind: "not_found" }
  | { readonly kind: "forbidden" }
  | { readonly kind: "payload_too_large" }
  | { readonly kind: "error" };

function mapFailureStatus(status: number): TemplateFailure {
  if (status === 401) return { kind: "unauthenticated" };
  if (status === 403) return { kind: "forbidden" };
  if (status === 404 || status === 503) return { kind: "unavailable" };
  if (status === 413) return { kind: "payload_too_large" };
  return { kind: "error" };
}

function byteLengthUtf8(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

export async function listTemplates(
  filter: { readonly scope: TemplateScope; readonly category?: TemplateCategory },
  fetchImpl: typeof fetch = fetch,
): Promise<
  { readonly kind: "ok"; readonly templates: readonly TemplateRecord[] } | TemplateFailure
> {
  const params = new URLSearchParams({ scope: filter.scope });
  if (filter.category !== undefined) params.set("category", filter.category);
  try {
    const res = await fetchImpl(`/api/templates?${params.toString()}`, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!res.ok) return mapFailureStatus(res.status);
    const parsed = listSchema.safeParse(await res.json());
    return parsed.success ? { kind: "ok", templates: parsed.data.templates } : { kind: "error" };
  } catch {
    return { kind: "error" };
  }
}

export async function createTemplate(
  input: CreateTemplateInput,
  fetchImpl: typeof fetch = fetch,
): Promise<{ readonly kind: "ok"; readonly template: TemplateRecord } | TemplateFailure> {
  if (byteLengthUtf8(JSON.stringify(input.snapshotJson)) > MAX_TEMPLATE_SNAPSHOT_BYTES) {
    return { kind: "payload_too_large" };
  }
  try {
    const res = await fetchImpl("/api/templates", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!res.ok) return mapFailureStatus(res.status);
    const parsed = singleSchema.safeParse(await res.json());
    return parsed.success ? { kind: "ok", template: parsed.data.template } : { kind: "error" };
  } catch {
    return { kind: "error" };
  }
}

export async function duplicateTemplate(
  id: string,
  name?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ readonly kind: "ok"; readonly template: TemplateRecord } | TemplateFailure> {
  try {
    const res = await fetchImpl(`/api/templates/${encodeURIComponent(id)}/duplicate`, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(name ? { name } : {}),
    });
    if (!res.ok) return mapFailureStatus(res.status);
    const parsed = singleSchema.safeParse(await res.json());
    return parsed.success ? { kind: "ok", template: parsed.data.template } : { kind: "error" };
  } catch {
    return { kind: "error" };
  }
}

export async function deleteTemplate(
  id: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ readonly kind: "ok" } | TemplateFailure> {
  try {
    const res = await fetchImpl(`/api/templates/${encodeURIComponent(id)}`, {
      method: "DELETE",
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!res.ok) return mapFailureStatus(res.status);
    return { kind: "ok" };
  } catch {
    return { kind: "error" };
  }
}

export async function useTemplate(
  id: string,
  fetchImpl: typeof fetch = fetch,
): Promise<
  | {
      readonly kind: "ok";
      readonly template: TemplateRecord;
      readonly projectPayload: TemplateProjectSeed;
    }
  | TemplateFailure
> {
  try {
    const res = await fetchImpl(`/api/templates/${encodeURIComponent(id)}/use`, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    if (!res.ok) return mapFailureStatus(res.status);
    const parsed = useSchema.safeParse(await res.json());
    return parsed.success
      ? { kind: "ok", template: parsed.data.template, projectPayload: parsed.data.projectPayload }
      : { kind: "error" };
  } catch {
    return { kind: "error" };
  }
}
