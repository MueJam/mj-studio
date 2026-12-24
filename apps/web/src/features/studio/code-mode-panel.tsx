import type { ComponentDefinition } from "@muejam/sdk";
import { useEffect, useMemo, useRef, useState } from "react";
import type { TimelineViewModel } from "../timeline/types";
import type { StudioMediaBinItem } from "../viewport/types";
import { CodeChatList } from "./code-mode-chat-list";
import type { ChatMessage } from "./code-mode-chat-message";
import { CodeModeComposer } from "./code-mode-composer";
import { buildCodeModeHost } from "./code-mode-host";
import { generateCodeModePlan } from "./code-mode-runner";

export interface CodeModePanelProps {
  readonly projectId: string;
  readonly revision: number;
  readonly model: TimelineViewModel;
  readonly binItems: readonly StudioMediaBinItem[];
  readonly components: readonly ComponentDefinition[];
  readonly selectedClipIds: readonly string[];
  readonly getPlayheadFlicks: () => number;
  readonly onSaveComponents: (components: readonly ComponentDefinition[]) => Promise<boolean>;
  readonly onAnnounce: (message: string) => void;
}

const GREETING: ChatMessage = {
  id: "greeting",
  role: "assistant",
  text: "Describe the component you want to build. I will reply with a Markdown plan first — nothing is built until you click Approve & build.",
};

export function CodeModePanel(p: CodeModePanelProps) {
  const [messages, setMessages] = useState<readonly ChatMessage[]>([GREETING]);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const counterRef = useRef(0);
  const endRef = useRef<HTMLDivElement | null>(null);
  const host = useMemo(
    () =>
      buildCodeModeHost({
        projectId: p.projectId,
        revision: p.revision,
        model: p.model,
        binItems: p.binItems,
        selectedClipIds: p.selectedClipIds,
        getPlayheadFlicks: p.getPlayheadFlicks,
      }),
    [p.projectId, p.revision, p.model, p.binItems, p.selectedClipIds, p.getPlayheadFlicks],
  );

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, busy]);

  function nextId(role: string): string {
    counterRef.current += 1;
    return `${role}-${counterRef.current}-${Date.now().toString(36)}`;
  }

  async function submit(): Promise<void> {
    const text = prompt.trim();
    if (text.length === 0 || busy) return;
    setPrompt("");
    setMessages((prev) => [...prev, { id: nextId("user"), role: "user", text }]);
    setBusy(true);
    try {
      const result = await generateCodeModePlan(host, text);
      setMessages((prev) => [
        ...prev,
        {
          id: nextId("assistant"),
          role: "assistant",
          plan: result.plan,
          components: result.components,
          credits: result.credits,
          source: result.source,
          status: "plan",
        },
      ]);
      p.onAnnounce("AI plan ready. Review the Markdown plan and approve to build.");
    } catch (error) {
      setMessages((prev) => [
        ...prev,
        {
          id: nextId("assistant"),
          role: "assistant",
          text:
            error instanceof Error
              ? `I could not plan that: ${error.message}`
              : "I could not plan that.",
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  async function approve(messageId: string): Promise<void> {
    const target = messages.find((message) => message.id === messageId);
    if (target?.components === undefined || target.components.length === 0) return;
    setBusy(true);
    try {
      const ok = await p.onSaveComponents(target.components);
      setMessages((prev) =>
        prev.map((message) =>
          message.id === messageId ? { ...message, status: ok ? "built" : "plan" } : message,
        ),
      );
      if (ok) p.onAnnounce("AI built and saved the components.");
    } finally {
      setBusy(false);
    }
  }

  function discard(messageId: string): void {
    setMessages((prev) =>
      prev.map((message) =>
        message.id === messageId ? { ...message, status: "discarded" } : message,
      ),
    );
  }

  return (
    <div className="code-panel" data-testid="code-mode-panel">
      <div className="code-panel__head">
        <div>
          <h3>Muejam AI</h3>
          <p>Prompt → Markdown plan → you approve → I build.</p>
        </div>
        <span className="code-panel__status-pill">{p.components.length} saved</span>
      </div>
      <CodeChatList
        messages={messages}
        busy={busy}
        endRef={endRef}
        onApprove={(id) => void approve(id)}
        onDiscard={discard}
      />
      <CodeModeComposer
        prompt={prompt}
        busy={busy}
        onPromptChange={setPrompt}
        onSubmit={() => void submit()}
      />
    </div>
  );
}
