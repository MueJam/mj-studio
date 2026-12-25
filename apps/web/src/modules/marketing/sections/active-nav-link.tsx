"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { cx } from "../../../lib/cx";

function normalizePathname(value: string): string {
  if (value.length <= 1) return value;
  const trimmed = value.replace(/\/+$/, "");
  return trimmed.length > 0 ? trimmed : "/";
}

export interface ActiveNavLinkProps {
  readonly href: string;
  readonly className?: string;
  readonly activeClassName?: string;
  readonly onClick?: () => void;
  readonly children: ReactNode;
}

export function ActiveNavLink({
  href,
  className,
  activeClassName,
  onClick,
  children,
}: ActiveNavLinkProps) {
  const pathname = normalizePathname(usePathname() ?? "/");
  const target = normalizePathname(href);
  const isActive = pathname === target;

  return (
    <Link
      href={href}
      aria-current={isActive ? "page" : undefined}
      onClick={onClick}
      className={cx(className, isActive && activeClassName)}
    >
      {children}
    </Link>
  );
}
