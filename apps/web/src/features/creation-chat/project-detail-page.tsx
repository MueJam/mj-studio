import { Badge, Card, CardHeader, Notice, PageHeader } from "@muejam/ui";
import { useEffect, useState } from "react";
import { useLocale } from "../i18n";
import { AssetTray } from "./asset-tray";
import {
  buildCreateChatHref,
  buildStudioHref,
  type CreationChatAsset,
  getProjectDetail,
  listProjectAssets,
  type ProjectDetailSummary,
} from "./creation-chat-api";
import "./creation-chat.css";

export interface ProjectDetailPageProps {
  readonly projectId: string;
}

export function ProjectDetailPage({ projectId }: ProjectDetailPageProps) {
  const { locale } = useLocale();
  const isAr = locale === "ar";
  const [project, setProject] = useState<ProjectDetailSummary>({
    id: projectId,
    title: `Project ${projectId.slice(0, 8)}`,
  });
  const [assets, setAssets] = useState<readonly CreationChatAsset[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([getProjectDetail(projectId), listProjectAssets(projectId)])
      .then(([detail, loadedAssets]) => {
        if (!active) return;
        setProject(detail);
        setAssets(loadedAssets);
      })
      .catch(() => {
        if (active) {
          setError(isAr ? "تعذر تحميل بيانات المشروع." : "Could not load project metadata.");
        }
      });
    return () => {
      active = false;
    };
  }, [projectId, isAr]);

  return (
    <div className="chat-layout" data-testid="project-detail-page">
      <PageHeader
        eyebrow={isAr ? "تفاصيل المشروع" : "Project Detail"}
        title={project.title}
        description={
          project.description ??
          (isAr
            ? "إدارة أصول المشروع وفتحه في الاستوديو أو محادثة الإنشاء."
            : "Manage assets and launch into Studio or Creation Chat.")
        }
        actions={
          <div className="mjs-app__row">
            <a
              className="btn btn--primary"
              data-hard-nav="studio"
              href={buildStudioHref(projectId)}
            >
              {isAr ? "فتح في الاستوديو" : "Open in Studio"}
            </a>
            <a className="btn btn--secondary" href={buildCreateChatHref(projectId)}>
              {isAr ? "محادثة الإنشاء" : "Creation Chat"}
            </a>
          </div>
        }
      />
      {error !== null ? <Notice tone="error">{error}</Notice> : null}
      <Card>
        <CardHeader title={isAr ? "ملخص المشروع" : "Project summary"} />
        <div className="mjs-app__row">
          <Badge>{project.aspectRatio ?? "16:9"}</Badge>
          <Badge>
            {assets.length} {isAr ? "أصل" : "assets"}
          </Badge>
          <span className="mjs-app__muted">{project.id}</span>
        </div>
      </Card>
      <AssetTray projectId={projectId} assets={assets} isAr={isAr} />
    </div>
  );
}

export default ProjectDetailPage;
