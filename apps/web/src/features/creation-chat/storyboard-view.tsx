import { Badge, Button, Card, CardHeader, EmptyState } from "@muejam/ui";
import type { StoryboardScene } from "./creation-chat-api";

export interface StoryboardViewProps {
  readonly scenes: readonly StoryboardScene[];
  readonly isAr: boolean;
  readonly onApprove?: () => void;
  readonly onRevise?: () => void;
}

function SceneCard({ scene }: { readonly scene: StoryboardScene }) {
  return (
    <article className="chat-scene">
      <div className="mjs-app__row">
        <strong>{scene.title}</strong>
        {scene.durationSec !== undefined ? <Badge>{scene.durationSec}s</Badge> : null}
      </div>
      <p className="mjs-app__muted">{scene.narration}</p>
    </article>
  );
}

function StoryboardActions({
  isAr,
  onApprove,
  onRevise,
}: {
  readonly isAr: boolean;
  readonly onApprove?: () => void;
  readonly onRevise?: () => void;
}) {
  return (
    <div className="mjs-app__row">
      {onApprove ? (
        <Button variant="primary" onClick={onApprove}>
          {isAr ? "اعتماد المشاهد" : "Approve storyboard"}
        </Button>
      ) : null}
      {onRevise ? (
        <Button variant="default" onClick={onRevise}>
          {isAr ? "طلب تعديل" : "Request revision"}
        </Button>
      ) : null}
    </div>
  );
}

export function StoryboardView({ scenes, isAr, onApprove, onRevise }: StoryboardViewProps) {
  const copy = (en: string, ar: string) => (isAr ? ar : en);
  return (
    <Card>
      <CardHeader
        title={copy("Storyboard approval", "اعتماد لوحة القصة (Storyboard)")}
        description={copy(
          "Review the proposed scenes before sending them to Studio.",
          "راجع المشاهد المقترحة قبل المتابعة إلى الاستوديو.",
        )}
      />
      {scenes.length === 0 ? (
        <EmptyState
          title={copy("Waiting for storyboard", "بانتظار لوحة القصة")}
          body={copy(
            "Submit a prompt to generate structured scenes.",
            "أرسل وصفاً لإنشاء خطة مشاهد متكاملة.",
          )}
        />
      ) : (
        <div className="chat-storyboard-list" data-testid="storyboard-view">
          {scenes.map((scene) => (
            <SceneCard key={scene.sceneId} scene={scene} />
          ))}
          <StoryboardActions isAr={isAr} onApprove={onApprove} onRevise={onRevise} />
        </div>
      )}
    </Card>
  );
}

export default StoryboardView;
