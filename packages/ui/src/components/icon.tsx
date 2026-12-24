import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Captions,
  Check,
  ChevronDown,
  Clock3,
  Frame,
  LockKeyhole,
  type LucideIcon,
  Minus,
  Play,
  Plus,
  Scissors,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";

export type IconName =
  | "arrow-right"
  | "arrow-down"
  | "arrow-up-right"
  | "check"
  | "plus"
  | "minus"
  | "chevron-down"
  | "lock"
  | "spark"
  | "cut"
  | "captions"
  | "frame"
  | "play"
  | "shield"
  | "clock"
  | "close";

const ICONS: Record<IconName, LucideIcon> = {
  "arrow-right": ArrowRight,
  "arrow-down": ArrowDown,
  "arrow-up-right": ArrowUpRight,
  check: Check,
  plus: Plus,
  minus: Minus,
  "chevron-down": ChevronDown,
  lock: LockKeyhole,
  spark: Sparkles,
  cut: Scissors,
  captions: Captions,
  frame: Frame,
  play: Play,
  shield: ShieldCheck,
  clock: Clock3,
  close: X,
};

export interface IconProps {
  readonly name: IconName;
  readonly size?: number;
  readonly className?: string;
}

export function Icon({ name, size = 20, className }: IconProps) {
  const Glyph = ICONS[name];
  return (
    <Glyph
      className={className}
      width={size}
      height={size}
      strokeWidth={1.75}
      aria-hidden="true"
      focusable="false"
    />
  );
}

export default Icon;
