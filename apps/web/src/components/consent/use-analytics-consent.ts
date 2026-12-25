"use client";

import { useSyncExternalStore } from "react";
import {
  type ConsentSnapshot,
  getAnalyticsClient,
  SERVER_CONSENT_SNAPSHOT,
} from "../../lib/analytics";

const client = getAnalyticsClient();
const subscribe = (listener: () => void) => client.subscribe(listener);
const getClientSnapshot = () => client.getSnapshot();
const getServerSnapshot = () => SERVER_CONSENT_SNAPSHOT;

export function useAnalyticsConsent(): ConsentSnapshot {
  return useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
}
