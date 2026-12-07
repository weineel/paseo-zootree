import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { defineTranslations, PluginTranslationRuntime } from "../node_modules/@getpaseo/plugin/dist/client/translations.js";

const locales = ["en", "ar", "es", "fr", "ja", "ko", "pt-BR", "ru", "zh-CN"] as const;
const catalog = (locale: string): Record<string, Record<string, string>> =>
  JSON.parse(readFileSync(new URL(`../client/locales/${locale}.json`, import.meta.url), "utf8"));
const en = catalog("en");
const resources: Record<string, ReturnType<typeof catalog>> & { en: typeof en } = { ...Object.fromEntries(locales.map((locale) => [locale, catalog(locale)])), en };
const messages = defineTranslations({ resources });

test("all nine plugin languages supply their own messages and plural forms", () => {
  for (const locale of locales) {
    const translation = resources[locale];
    const categories = new Intl.PluralRules(locale).resolvedOptions().pluralCategories;
    for (const [group, english] of Object.entries(en)) {
      for (const key of Object.keys(english)) {
        if (key.endsWith("_other")) {
          for (const category of categories) {
            assert.ok(translation[group]?.[`${key.slice(0, -6)}_${category}`]?.trim(), `${locale}: ${group}.${key} (${category})`);
          }
        } else if (!key.endsWith("_one")) {
          assert.ok(translation[group]?.[key]?.trim(), `${locale}: ${group}.${key}`);
        }
      }
    }
  }
});

test("Paseo resolves placeholders and English fallback for a missing translation", () => {
  const resource = defineTranslations({ resources: { en: { heading: "Repository {{name}}" }, ja: {} } });
  const runtime = new PluginTranslationRuntime({ getLocale: () => "ja", subscribe: () => () => {} });
  try {
    assert.equal(runtime.t(resource, "heading", { name: "demo" }), "Repository demo");
    assert.equal(runtime.t(messages, "repo.management", { count: 0 }), "リポジトリ管理");
  } finally {
    runtime.dispose();
  }
});
