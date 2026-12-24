import { Badge, Card, CardHeader, EmptyState } from "@muejam/ui";
import { buildStudioHref, type CreationChatAsset } from "./creation-chat-api";

export interface AssetTrayProps {
  readonly projectId: string;
  readonly assets: readonly CreationChatAsset[];
  readonly isAr: boolean;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function AssetTray({ projectId, assets, isAr }: AssetTrayProps) {
  return (
    <Card>
      <CardHeader
        title={isAr ? "صينية الأصول المولّدة" : "Generated asset tray"}
        action={
          <a
            className="btn btn--secondary btn--sm"
            data-hard-nav="studio"
            href={buildStudioHref(projectId)}
          >
            {isAr ? "فتح في الاستوديو" : "Open in Studio"}
          </a>
        }
      />
      {assets.length === 0 ? (
        <EmptyState
          title={isAr ? "لا توجد أصول بعد" : "No assets generated yet"}
          body={
            isAr
              ? "ستظهر الوسائط المولّدة هنا فور جاهزيتها."
              : "Generated media assets appear here as soon as they finish."
          }
        />
      ) : (
        <div className="chat-asset-tray" data-testid="asset-tray">
          {assets.map((asset) => (
            <div key={asset.id} className="chat-asset-item">
              <span>{asset.mediaType}</span>
              <div className="mjs-app__row">
                {asset.masterW !== null && asset.masterH !== null ? (
                  <Badge>
                    {asset.masterW}x{asset.masterH}
                  </Badge>
                ) : null}
                <Badge>{formatSize(asset.sizeBytes)}</Badge>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export default AssetTray;
