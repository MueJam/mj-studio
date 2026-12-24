export interface CodeModeComposerProps {
  readonly prompt: string;
  readonly busy: boolean;
  readonly onPromptChange: (value: string) => void;
  readonly onSubmit: () => void;
}

export function CodeModeComposer(p: CodeModeComposerProps) {
  return (
    <form
      className="code-composer"
      onSubmit={(event) => {
        event.preventDefault();
        p.onSubmit();
      }}
    >
      <label className="visually-hidden" htmlFor="code-mode-prompt">
        Describe the component to build
      </label>
      <textarea
        id="code-mode-prompt"
        name="codeModePrompt"
        rows={2}
        maxLength={800}
        value={p.prompt}
        placeholder="Describe what you want… e.g. A 3D spinning cube title card for 4 seconds"
        onChange={(event) => p.onPromptChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            p.onSubmit();
          }
        }}
      />
      <button
        type="submit"
        className="btn btn--primary btn--sm"
        disabled={p.busy || p.prompt.trim().length === 0}
      >
        {p.busy ? "Thinking…" : "Send"}
      </button>
    </form>
  );
}
