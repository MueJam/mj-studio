"use client";

import { useEffect, useState } from "react";
import type { IStudioPlaybackBridge } from "../stage/types";

export interface BridgePlaying {
  readonly playing: boolean;
  readonly setPlaying: (playing: boolean) => void;
}

export function useBridgePlaying(bridge: IStudioPlaybackBridge): BridgePlaying {
  const [playing, setPlaying] = useState<boolean>(() => bridge.isPlaying());
  useEffect(() => {
    setPlaying(bridge.isPlaying());
    return bridge.subscribePlaying?.(setPlaying);
  }, [bridge]);
  return { playing, setPlaying };
}
