import { Badge, Card, CardHeader } from "@muejam/ui";
import type { DemoPlanResult, DemoTtsPreview } from "./demo-api";

export function DemoScenesCard({
  plan,
  isAr,
}: {
  readonly plan: DemoPlanResult;
  readonly isAr: boolean;
}) {
  return (
    <Card>
      <CardHeader
        title={isAr ? "خطة المشاهد" : "Prepared scenes"}
        action={<Badge>{plan.scenes.length}</Badge>}
      />
      <div className="demo-scenes">
        {plan.scenes.map((scene) => (
          <article key={scene.sceneId} className="demo-scene-card">
            <strong>
              {scene.sceneId} · {scene.durationSec}s
            </strong>
            <p className="mjs-app__muted">{scene.narration}</p>
          </article>
        ))}
      </div>
    </Card>
  );
}

export function DemoTtsCard({
  tts,
  isAr,
}: {
  readonly tts: DemoTtsPreview;
  readonly isAr: boolean;
}) {
  return (
    <Card>
      <CardHeader
        title={isAr ? "معاينة الصوت" : "TTS preview"}
        action={<Badge>{tts.mimeType}</Badge>}
      />
      <audio controls src={`data:${tts.mimeType};base64,${tts.audioBase64}`}>
        <track kind="captions" label={isAr ? "نص المعاينة" : "Preview transcript"} />
      </audio>
    </Card>
  );
}
