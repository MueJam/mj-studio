import { emptyIngestResponse, handleIngestRequest } from "../../../lib/analytics/ingest-handler";

export async function POST(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  const { path } = await context.params;
  return handleIngestRequest(request, path);
}

export function GET(): Response {
  return emptyIngestResponse(405, { Allow: "POST" });
}
export function PUT(): Response {
  return emptyIngestResponse(405, { Allow: "POST" });
}
export function PATCH(): Response {
  return emptyIngestResponse(405, { Allow: "POST" });
}
export function DELETE(): Response {
  return emptyIngestResponse(405, { Allow: "POST" });
}
