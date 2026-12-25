"use client";

import { Pause, Play } from "lucide-react";
import { useEffect, useState } from "react";
import type { IStudioPlaybackBridge } from "../../../studio-runtime/stage/types";
import styles from "../../../styles/studio/studio-timeline.module.css";
import { useStudioCopy } from "../chrome/copy";

export interface StudioTransportButtonProps {
  readonly bridge: IStudioPlaybackBridge;
}

/** Leaf component owning `playing` state exclusively so Chrome shell gets 0 playback renders. */
export function StudioTransportButton({ bridge }: StudioTransportButtonProps) {
  const copy = useStudioCopy();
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
      className={styles.playBtn}
      data-testid="transport-play"
      data-playing={playing ? "true" : "false"}
      aria-label={playing ? copy.timeline.pause : copy.timeline.play}
      aria-pressed={playing}
      onClick={handleToggle}
    >
      {playing ? (
        <Pause aria-hidden="true" className="size-4" />
      ) : (
        <Play aria-hidden="true" className="size-4" />
      )}
    </button>
  );
}
