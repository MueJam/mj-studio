"use client";

import { Pause, Play } from "lucide-react";
import { useEffect, useState } from "react";
import type { IStudioPlaybackBridge } from "../../../studio-runtime/stage/types";
import type { MobileStudioCopy } from "./mobile-copy";

export interface MobileTransportButtonProps {
  readonly copy: MobileStudioCopy;
  readonly bridge: IStudioPlaybackBridge;
}

/** Leaf component owning `playing` state exclusively (0 parent renders during playback). */
export function MobileTransportButton({ copy, bridge }: MobileTransportButtonProps) {
  const [playing, setPlaying] = useState(() => bridge.isPlaying());

  useEffect(() => {
    setPlaying(bridge.isPlaying());
    if (bridge.subscribePlaying === undefined) return undefined;
    return bridge.subscribePlaying((next) => setPlaying(next));
  }, [bridge]);

  function handleToggle(): void {
    bridge.togglePlay();
    setPlaying(bridge.isPlaying());
  }

  return (
    <button
      type="button"
      data-testid="transport-play"
      data-playing={playing ? "true" : "false"}
      aria-label={playing ? copy.pause : copy.play}
      aria-pressed={playing}
      onClick={handleToggle}
      className="mj-focus-ring inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-iris bg-iris text-on-iris hover:bg-iris-pressed"
    >
      {playing ? (
        <Pause aria-hidden="true" className="size-5" />
      ) : (
        <Play aria-hidden="true" className="size-5" />
      )}
    </button>
  );
}
