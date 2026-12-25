"use client";

import { ExtraPanelShell, type StudioExtraPanelProps } from "./extra-panel-shell";

export default function MotionPacksPanel(props: StudioExtraPanelProps) {
  return <ExtraPanelShell id="motion" projectTitle={props.projectTitle} onClose={props.onClose} />;
}
