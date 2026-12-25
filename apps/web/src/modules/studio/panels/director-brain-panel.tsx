"use client";

import { ExtraPanelShell, type StudioExtraPanelProps } from "./extra-panel-shell";

export default function DirectorBrainPanel(props: StudioExtraPanelProps) {
  return (
    <ExtraPanelShell id="director" projectTitle={props.projectTitle} onClose={props.onClose} />
  );
}
