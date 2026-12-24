import type { ProjectedTranscriptWord } from "./types";

export function swapWordOrder(
  words: readonly ProjectedTranscriptWord[],
  wordId: string,
  dir: "up" | "down",
): string[] | null {
  const order = words.map((w) => w.word.wordId);
  const idx = order.indexOf(wordId);
  const nextIdx = dir === "up" ? idx - 1 : idx + 1;
  if (idx < 0 || nextIdx < 0 || nextIdx >= order.length) return null;
  const next = [...order];
  const tmp = next[nextIdx] as string;
  next[nextIdx] = next[idx] as string;
  next[idx] = tmp;
  return next;
}

export function dropWordOrder(
  words: readonly ProjectedTranscriptWord[],
  srcId: string,
  dstId: string,
): string[] | null {
  const order = words.map((w) => w.word.wordId).filter((id) => id !== srcId);
  const dst = order.indexOf(dstId);
  if (dst < 0) return null;
  order.splice(dst, 0, srcId);
  return order;
}

export function toggleWordId(prev: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(prev);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}
