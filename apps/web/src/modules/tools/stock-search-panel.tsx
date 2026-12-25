"use client";

import { Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, Field, Input, Notice, Select } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import { StockResultsList } from "./stock-results-list";
import { type StockMediaItem, searchStockMedia } from "./tools-api";
import { getToolsCopy } from "./tools-copy";

export function StockSearchPanel({ locale }: { readonly locale: Locale }) {
  const copy = getToolsCopy(locale);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<"sfx" | "video" | "image">("sfx");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<readonly StockMediaItem[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "unavailable" | "error">(
    "idle",
  );
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    return () => {
      seqRef.current += 1;
      abortRef.current?.abort();
    };
  }, []);

  function applyResult(res: Awaited<ReturnType<typeof searchStockMedia>>, targetPage: number) {
    if (res.kind === "unauthenticated") return window.location.assign(`/${locale}/sign-in`);
    if (res.kind === "invalid_input") {
      setError(copy.stockInvalidQuery);
      return setStatus("idle");
    }
    if (res.kind !== "ok") return setStatus(res.kind === "unavailable" ? "unavailable" : "error");
    setItems(res.items);
    setPage(targetPage);
    setStatus("ready");
  }

  async function runSearch(targetPage: number) {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    const seq = ++seqRef.current;
    setError(null);
    setStatus("loading");
    const res = await searchStockMedia({ query, kind, page: targetPage, perPage: 12 }, ac.signal);
    if (seqRef.current === seq && !ac.signal.aborted) applyResult(res, targetPage);
  }

  return (
    <section
      aria-label={copy.stockHeading}
      className="flex flex-col gap-4 border-2 border-border bg-paper-raised p-5"
    >
      <h2 className="m-0 text-h3 font-semibold text-ink">{copy.stockHeading}</h2>
      <form
        className="flex flex-col gap-3 sm:flex-row sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          void runSearch(1);
        }}
      >
        <div className="flex-1">
          <Field label={copy.stockQueryLabel} error={error}>
            <Input
              value={query}
              maxLength={100}
              placeholder={copy.stockQueryPlaceholder}
              onChange={(event) => setQuery(event.target.value)}
            />
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label={copy.stockKindLabel}>
            <Select
              value={kind}
              onChange={(event) => setKind(event.target.value as "sfx" | "video" | "image")}
            >
              <option value="sfx">SFX</option>
              <option value="video">Video</option>
              <option value="image">Image</option>
            </Select>
          </Field>
        </div>
        <Button type="submit" variant="secondary" disabled={status === "loading"}>
          <Search aria-hidden="true" className="size-4" />
          {copy.stockSearchAction}
        </Button>
      </form>
      {status === "unavailable" ? (
        <Notice tone="info" title={copy.unavailableTitle}>
          {copy.unavailableBody}
        </Notice>
      ) : null}
      {status === "error" ? <Notice tone="error">{copy.genericErrorNotice}</Notice> : null}
      {status === "ready" && items.length === 0 ? (
        <p className="m-0 text-small text-ink-muted">{copy.stockEmpty}</p>
      ) : null}
      {status === "ready" && items.length > 0 ? (
        <StockResultsList
          items={items}
          page={page}
          copy={copy}
          onPageChange={(next) => void runSearch(next)}
        />
      ) : null}
    </section>
  );
}
