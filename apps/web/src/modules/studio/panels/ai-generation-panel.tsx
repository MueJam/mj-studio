"use client";

import { ExtraPanelShell, type StudioExtraPanelProps } from "./extra-panel-shell";

export default function AiGenerationPanel(props: StudioExtraPanelProps) {
  return <ExtraPanelShell id="ai-gen" projectTitle={props.projectTitle} onClose={props.onClose} />;
}
