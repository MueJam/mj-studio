interface IconProps {
  readonly size?: number;
}

function SvgIcon({ size = 16, children }: IconProps & { readonly children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function PlayIcon({ size }: IconProps) {
  return (
    <SvgIcon size={size}>
      <polygon points="6 4 20 12 6 20 6 4" fill="currentColor" />
    </SvgIcon>
  );
}

export function PauseIcon({ size }: IconProps) {
  return (
    <SvgIcon size={size}>
      <rect x="6" y="4" width="4" height="16" fill="currentColor" />
      <rect x="14" y="4" width="4" height="16" fill="currentColor" />
    </SvgIcon>
  );
}

export function StepBackIcon({ size }: IconProps) {
  return (
    <SvgIcon size={size}>
      <line x1="6" y1="5" x2="6" y2="19" />
      <polygon points="18 5 9 12 18 19 18 5" />
    </SvgIcon>
  );
}

export function StepForwardIcon({ size }: IconProps) {
  return (
    <SvgIcon size={size}>
      <line x1="18" y1="5" x2="18" y2="19" />
      <polygon points="6 5 15 12 6 19 6 5" />
    </SvgIcon>
  );
}

export function KeyboardIcon({ size }: IconProps) {
  return (
    <SvgIcon size={size}>
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M8 13h8" />
    </SvgIcon>
  );
}

export function ThemeIcon({ size }: IconProps) {
  return (
    <SvgIcon size={size}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </SvgIcon>
  );
}
