"use client";

import { TOOLS_REGISTRY, type ToolCategory } from "@muejam/sdk";
import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Button, EmptyState, Input, Notice, Tabs } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import { ToolCard } from "./tool-card";
import { filterTools } from "./tool-schemas";
import { getToolsCopy } from "./tools-copy";

const CATEGORY_ORDER: readonly ToolCategory[] = [
  "editor",
  "writing",
  "audio",
  "visual",
  "automation",
];

export function ToolsHubWorkspace({
  locale,
  initialCategory = "all",
}: {
  readonly locale: Locale;
  readonly initialCategory?: ToolCategory | "all";
}) {
  const copy = getToolsCopy(locale);
  const [category, setCategory] = useState<ToolCategory | "all">(initialCategory);
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => filterTools(TOOLS_REGISTRY, category, query), [category, query]);

  const panelContent =
    filtered.length === 0 ? (
      <EmptyState
        title={copy.noMatchesTitle}
        description={copy.noMatchesBody}
        action={
          <Button type="button" variant="secondary" onClick={() => setQuery("")}>
            {copy.clearSearch}
          </Button>
        }
      />
    ) : (
      <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
        {filtered.map((tool) => (
          <ToolCard key={tool.id} tool={tool} locale={locale} copy={copy} />
        ))}
      </ul>
    );

  const tabItems = [
    { value: "all", label: copy.categoryAll, content: category === "all" ? panelContent : null },
    ...CATEGORY_ORDER.map((id) => ({
      value: id,
      label: copy.categoryLabels[id],
      content: category === id ? panelContent : null,
    })),
  ];

  return (
    <div className="flex flex-col gap-6" data-testid="tools-hub">
      <Notice tone="info" title={copy.hubBetaNoticeTitle}>
        {copy.hubBetaNoticeBody}
      </Notice>
      <div className="flex flex-col gap-4">
        <div className="relative w-full sm:max-w-md">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
          />
          <Input
            type="search"
            aria-label={copy.searchLabel}
            placeholder={copy.searchPlaceholder}
            value={query}
            className="ps-10"
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <Tabs
          label={copy.categoriesLabel}
          items={tabItems}
          value={category}
          onValueChange={(next) => setCategory(next as ToolCategory | "all")}
        />
      </div>
    </div>
  );
}
