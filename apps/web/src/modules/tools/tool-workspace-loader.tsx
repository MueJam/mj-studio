"use client";

import type { ToolDescriptor } from "@muejam/sdk";
import dynamic from "next/dynamic";
import { Skeleton } from "../../components/ui";
import type { Locale } from "../../lib/locale";

const LazyToolWorkspaceView = dynamic(
  () => import("./tool-workspace-view").then((m) => m.ToolWorkspaceView),
  {
    ssr: false,
    loading: () => (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-12 w-2/3" />
        <Skeleton className="h-48 w-full" />
      </div>
    ),
  },
);

export function ToolWorkspaceLoader({
  tool,
  locale,
}: {
  readonly tool: ToolDescriptor;
  readonly locale: Locale;
}) {
  return <LazyToolWorkspaceView tool={tool} locale={locale} />;
}
