import { Keyboard, Pause, Play, SkipBack, SkipForward, SunMoon } from "lucide-react";

interface IconProps {
  readonly size?: number;
}

export function PlayIcon({ size = 16 }: IconProps) {
  return <Play width={size} height={size} strokeWidth={1.75} aria-hidden="true" />;
}

export function PauseIcon({ size = 16 }: IconProps) {
  return <Pause width={size} height={size} strokeWidth={1.75} aria-hidden="true" />;
}

export function StepBackIcon({ size = 16 }: IconProps) {
  return <SkipBack width={size} height={size} strokeWidth={1.75} aria-hidden="true" />;
}

export function StepForwardIcon({ size = 16 }: IconProps) {
  return <SkipForward width={size} height={size} strokeWidth={1.75} aria-hidden="true" />;
}

export function KeyboardIcon({ size = 16 }: IconProps) {
  return <Keyboard width={size} height={size} strokeWidth={1.75} aria-hidden="true" />;
}

export function ThemeIcon({ size = 16 }: IconProps) {
  return <SunMoon width={size} height={size} strokeWidth={1.75} aria-hidden="true" />;
}
