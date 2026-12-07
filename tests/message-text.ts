import { defineTranslations, PluginTranslationRuntime } from "../node_modules/@getpaseo/plugin/dist/client/translations.js";
import { errorMessage, type Message } from "../shared/messages.ts";
import en from "../client/locales/en.json" with { type: "json" };
import zhCN from "../client/locales/zh-CN.json" with { type: "json" };

const catalog = defineTranslations({ resources: { en, "zh-CN": zhCN } });
const runtime = new PluginTranslationRuntime({ getLocale: () => "zh-CN", subscribe: () => () => {} });

export function messageText(value: Message): string {
  if (typeof value === "string") return value;
  const title = runtime.resolve(catalog.message(value.key as Parameters<typeof catalog.message>[0], (value.values ?? {}) as Parameters<typeof catalog.message>[1]));
  return [title, ...(value.details?.map(messageText) ?? [])].filter(Boolean).join("\n");
}

export function errorMatches(pattern: RegExp): (error: unknown) => boolean {
  return (error) => pattern.test(messageText(errorMessage(error)));
}
