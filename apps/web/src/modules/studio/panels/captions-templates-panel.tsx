"use client";

import { ExtraPanelShell, type StudioExtraPanelProps } from "./extra-panel-shell";

export default function CaptionsTemplatesPanel(props: StudioExtraPanelProps) {
  return (
    <ExtraPanelShell id="captions" projectTitle={props.projectTitle} onClose={props.onClose} />
  );
}
