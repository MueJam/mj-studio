import type { RefObject } from "react";
import { type ChatMessage, ChatMessageView } from "./code-mode-chat-message";

export interface CodeChatListProps {
  readonly messages: readonly ChatMessage[];
  readonly busy: boolean;
  readonly endRef: RefObject<HTMLDivElement | null>;
  readonly onApprove: (messageId: string) => void;
  readonly onDiscard: (messageId: string) => void;
}

export function CodeChatList(p: CodeChatListProps) {
  return (
    <div className="code-chat" aria-live="polite">
      {p.messages.map((message) => (
        <ChatMessageView
          key={message.id}
          message={message}
          busy={p.busy}
          onApprove={p.onApprove}
          onDiscard={p.onDiscard}
        />
      ))}
      {p.busy ? (
        <div className="code-chat__row code-chat__row--assistant">
          <div className="code-chat__avatar" aria-hidden="true">
            M
          </div>
          <div className="code-chat__bubble code-chat__bubble--assistant">
            <p className="code-chat__typing">Planning…</p>
          </div>
        </div>
      ) : null}
      <div ref={p.endRef} />
    </div>
  );
}
