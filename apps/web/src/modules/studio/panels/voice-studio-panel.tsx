"use client";

import { ExtraPanelShell, type StudioExtraPanelProps } from "./extra-panel-shell";

export default function VoiceStudioPanel(props: StudioExtraPanelProps) {
  return <ExtraPanelShell id="voice" projectTitle={props.projectTitle} onClose={props.onClose} />;
}
