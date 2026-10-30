import i18n from "i18next";
import { initReactI18next } from "react-i18next";

import admin from "~/locales/en/admin.json";
import app from "~/locales/en/app.json";
import auth from "~/locales/en/auth.json";
import common from "~/locales/en/common.json";
import errors from "~/locales/en/errors.json";
import publicSite from "~/locales/en/public.json";

// One namespace per area (NFR-15). English only at MVP; Hindi is deferred (Q-12).
// Strings are bundled so pre-rendered pages contain the final text.
export const resources = {
  en: { common, public: publicSite, auth, app, admin, errors },
} as const;

export const NAMESPACES = Object.keys(resources.en) as (keyof typeof resources.en)[];

if (!i18n.isInitialized) {
  void i18n.use(initReactI18next).init({
    lng: "en",
    fallbackLng: "en",
    ns: NAMESPACES,
    defaultNS: "common",
    resources,
    initAsync: false,
    interpolation: { escapeValue: false }, // React escapes already
    returnNull: false,
  });
}

export default i18n;
