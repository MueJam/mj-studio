import type { ComponentDefinition } from "@muejam/sdk";
import ReactMarkdown from "react-markdown";
import type { CodeModePlan } from "./code-mode-ai";
import { ComponentPreview } from "./code-mode-preview";

export interface ChatMessage {
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly text?: string;
  readonly plan?: CodeModePlan;
  readonly components?: readonly ComponentDefinition[];
  readonly credits?: number;
  readonly source?: "ai-api" | "local";
  readonly status?: "plan" | "built" | "discarded";
}

function downloadMarkdown(plan: CodeModePlan): void {
  const blob = new Blob([plan.markdown], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${
    plan.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "plan"
  }.md`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export interface ChatMessageViewProps {
  readonly message: ChatMessage;
  readonly busy: boolean;
  readonly onApprove: (messageId: string) => void;
  readonly onDiscard: (messageId: string) => void;
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: single message renderer handles plan/actions/status states
export function ChatMessageView(p: ChatMessageViewProps) {
  const { message } = p;
  if (message.role === "user") {
    return (
      <div className="code-chat__row code-chat__row--user">
        <div className="code-chat__bubble code-chat__bubble--user">{message.text}</div>
      </div>
    );
  }
  return (
    <div className="code-chat__row code-chat__row--assistant">
      <div className="code-chat__avatar" aria-hidden="true">
        M
      </div>
      <div className="code-chat__bubble code-chat__bubble--assistant">
        {message.text !== undefined ? <p>{message.text}</p> : null}
        {message.plan !== undefined ? (
          <div className="code-chat__plan" data-testid="code-ai-plan">
            <div className="code-chat__plan-head">
              <span className="badge badge--cobalt">Plan · Markdown</span>
              <span className="code-chat__plan-source">
                {message.source === "ai-api" ? "AI API" : "Local AI"}
              </span>
              <button
                type="button"
                className="code-chat__link-btn"
                data-testid="code-download-plan"
                onClick={() => downloadMarkdown(message.plan as CodeModePlan)}
              >
                Download .md
              </button>
            </div>
            <div className="code-chat__markdown">
              <ReactMarkdown>{message.plan.markdown}</ReactMarkdown>
            </div>
            {message.components !== undefined && message.components.length > 0 ? (
              <div className="code-panel__previews" data-testid="code-component-previews">
                {message.components.map((definition) => (
                  <ComponentPreview
                    key={definition.id}
                    definition={definition}
                    library={message.components ?? []}
                  />
                ))}
              </div>
            ) : null}
            {message.status === "plan" ? (
              <div className="code-chat__actions">
                <button
                  type="button"
                  className="btn btn--primary btn--sm"
                  data-testid="code-approve-build"
                  disabled={p.busy}
                  onClick={() => p.onApprove(message.id)}
                >
                  Approve &amp; build
                </button>
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  disabled={p.busy}
                  onClick={() => p.onDiscard(message.id)}
                >
                  Discard
                </button>
                <span className="code-chat__credits">
                  {message.credits ?? 0} credits estimated · nothing built yet
                </span>
              </div>
            ) : null}
            {message.status === "built" ? (
              <p className="code-chat__built" role="status">
                Built and saved {message.components?.length ?? 0} component
                {(message.components?.length ?? 0) === 1 ? "" : "s"} to this project.
              </p>
            ) : null}
            {message.status === "discarded" ? (
              <p className="code-chat__discarded">Plan discarded — nothing was built.</p>
            ) : null}
            <details className="code-chat__details">
              <summary>Inspect generated SDK code</summary>
              <pre>{message.plan.script}</pre>
            </details>
          </div>
        ) : null}
      </div>
    </div>
  );
}
