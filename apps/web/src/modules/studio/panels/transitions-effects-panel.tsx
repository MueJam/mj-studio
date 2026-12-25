"use client";

import { ExtraPanelShell, type StudioExtraPanelProps } from "./extra-panel-shell";

export default function TransitionsEffectsPanel(props: StudioExtraPanelProps) {
  return (
    <ExtraPanelShell id="transitions" projectTitle={props.projectTitle} onClose={props.onClose} />
  );
}
