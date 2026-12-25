"use client";

import { useSyncExternalStore } from "react";
import {
  type ConsentSnapshot,
  getAnalyticsClient,
  SERVER_CONSENT_SNAPSHOT,
} from "../../lib/analytics";

const client = getAnalyticsClient();

export function useAnalyticsConsent(): ConsentSnapshot {
  return useSyncExternalStore(
    (listener) => client.subscribe(listener),
    () => client.getSnapshot(),
    () => SERVER_CONSENT_SNAPSHOT,
  );
}
