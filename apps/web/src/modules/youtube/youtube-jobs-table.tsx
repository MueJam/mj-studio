import { Badge } from "../../components/ui/badge";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/table";
import type { YoutubeJobDto } from "./youtube-api";
import type { YoutubeCopy } from "./youtube-copy";

function toneForStatus(status: YoutubeJobDto["status"]): "info" | "success" | "warning" | "error" {
  if (status === "published" || status === "completed") return "success";
  if (status === "failed") return "error";
  if (status === "uploading" || status === "processing") return "info";
  return "warning";
}

function progressSummary(job: YoutubeJobDto): string | null {
  if (job.uploadProgressPct !== null) {
    return `${Math.min(100, Math.max(0, Math.round(job.uploadProgressPct)))}%`;
  }
  if (job.bytesUploaded === null || job.totalBytes === null || job.totalBytes <= 0) return null;
  const pct = Math.min(100, Math.round((job.bytesUploaded / job.totalBytes) * 100));
  return `${pct}%`;
}

export function YoutubeJobsTable({
  jobs,
  copy,
}: {
  readonly jobs: readonly YoutubeJobDto[];
  readonly copy: YoutubeCopy;
}) {
  if (jobs.length === 0) {
    return <p className="text-small text-ink-muted">{copy.noJobs}</p>;
  }
  return (
    <Table data-testid="youtube-jobs-table">
      <TableCaption>{copy.jobsCaption}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>{copy.colTitle}</TableHead>
          <TableHead>{copy.colChannel}</TableHead>
          <TableHead>{copy.colPrivacy}</TableHead>
          <TableHead>{copy.colStatus}</TableHead>
          <TableHead>{copy.colDetails}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {jobs.map((job) => {
          const pct = progressSummary(job);
          const safeVideoId =
            job.youtubeVideoId !== null && /^[A-Za-z0-9_-]{6,64}$/.test(job.youtubeVideoId)
              ? job.youtubeVideoId
              : null;
          return (
            <TableRow key={job.id}>
              <TableCell className="font-semibold">{job.title}</TableCell>
              <TableCell className="font-mono">{job.channelId}</TableCell>
              <TableCell>{copy.privacyLabels[job.privacyStatus] ?? job.privacyStatus}</TableCell>
              <TableCell>
                <Badge tone={toneForStatus(job.status)}>
                  {copy.statusLabels[job.status] ?? job.status}
                  {pct !== null ? ` · ${pct}` : ""}
                </Badge>
              </TableCell>
              <TableCell>
                {safeVideoId !== null ? (
                  <a
                    href={`https://www.youtube.com/watch?v=${safeVideoId}`}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="font-semibold text-iris underline underline-offset-4"
                  >
                    {copy.watchVideo}
                  </a>
                ) : (
                  <span className="text-ink-muted">{job.errorMessage ?? "—"}</span>
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
