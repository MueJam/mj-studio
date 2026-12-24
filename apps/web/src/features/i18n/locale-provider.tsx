import { createContext, type ReactNode, useContext, useMemo } from "react";
import {
  DEFAULT_LOCALE,
  getLocaleDirection,
  type Locale,
  type LocaleDirection,
  localizeHref,
} from "./locale";
import { getMessages, type Messages } from "./messages";

export interface LocaleContextValue {
  readonly locale: Locale;
  readonly direction: LocaleDirection;
  readonly messages: Messages;
  readonly localizeHref: (path: string) => string;
}

const defaultValue: LocaleContextValue = {
  locale: DEFAULT_LOCALE,
  direction: getLocaleDirection(DEFAULT_LOCALE),
  messages: getMessages(DEFAULT_LOCALE),
  localizeHref: (path: string) => localizeHref(DEFAULT_LOCALE, path),
};

const LocaleContext = createContext<LocaleContextValue>(defaultValue);

export interface LocaleProviderProps {
  readonly locale?: Locale;
  readonly wrapDir?: boolean;
  readonly children: ReactNode;
}

export function LocaleProvider({
  locale = DEFAULT_LOCALE,
  wrapDir = true,
  children,
}: LocaleProviderProps) {
  const value = useMemo<LocaleContextValue>(
    () => ({
      locale,
      direction: getLocaleDirection(locale),
      messages: getMessages(locale),
      localizeHref: (path: string) => localizeHref(locale, path),
    }),
    [locale],
  );

  return (
    <LocaleContext.Provider value={value}>
      {wrapDir ? (
        <div dir={value.direction} lang={value.locale}>
          {children}
        </div>
      ) : (
        children
      )}
    </LocaleContext.Provider>
  );
}

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext);
}
