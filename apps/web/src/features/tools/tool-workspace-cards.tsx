import type { ToolDescriptor } from "@muejam/sdk";
import { Button, Card } from "@muejam/ui";
import type { FormEvent } from "react";
import { ToolWorkspaceFields } from "./tool-workspace-fields";
import { buildStudioProjectHref, TOOL_FIELD_SCHEMAS } from "./tools-api";

export function StudioLauncherCard({ isAr }: { readonly isAr: boolean }) {
  return (
    <Card>
      <p>
        {isAr
          ? "افتح الاستوديو الكامل بعزل COOP/COEP."
          : "Launch the isolated WebGPU Video Studio."}
      </p>
      <div className="mjs-app__row">
        <a className="btn btn--primary" data-hard-nav="studio" href={buildStudioProjectHref()}>
          {isAr ? "فتح الاستوديو" : "Open Studio"}
        </a>
      </div>
    </Card>
  );
}

export function ToolRunCard({
  tool,
  values,
  isAr,
  running,
  onChange,
  onEstimate,
  onSubmit,
}: {
  readonly tool: ToolDescriptor;
  readonly values: Readonly<Record<string, string>>;
  readonly isAr: boolean;
  readonly running: boolean;
  readonly onChange: (name: string, next: string) => void;
  readonly onEstimate: () => void;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const runLabel = isAr ? "تشغيل الأداة" : "Run tool";
  const busyLabel = isAr ? "جارٍ التنفيذ..." : "Running...";
  return (
    <Card>
      <form className="mjs-app__form" onSubmit={onSubmit}>
        <ToolWorkspaceFields
          fields={TOOL_FIELD_SCHEMAS[tool.id]}
          values={values}
          isAr={isAr}
          onChange={onChange}
        />
        <div className="mjs-app__row">
          <Button type="button" variant="default" onClick={onEstimate}>
            {isAr ? "تحديث التكلفة" : "Estimate credits"}
          </Button>
          <Button type="submit" variant="primary" disabled={running}>
            {running ? busyLabel : runLabel}
          </Button>
        </div>
      </form>
    </Card>
  );
}
