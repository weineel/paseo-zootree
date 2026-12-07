import { defineTranslations, useTranslation } from "@getpaseo/plugin/client";
import type { Message } from "../shared/messages.ts";
import ar from "./locales/ar.json";
import en from "./locales/en.json";
import es from "./locales/es.json";
import fr from "./locales/fr.json";
import ja from "./locales/ja.json";
import ko from "./locales/ko.json";
import ptBR from "./locales/pt-BR.json";
import ru from "./locales/ru.json";
import zhCN from "./locales/zh-CN.json";

export const resources = { en, ar, es, fr, ja, ko, "pt-BR": ptBR, ru, "zh-CN": zhCN };
export const messages = defineTranslations({ resources });

export function useLocale() {
  const { t, locale } = useTranslation(messages);
  const render = (message: Message | null | undefined): string => {
    if (typeof message === "string") return message;
    if (!message) return "";
    let title: string;
    try {
      title = t(message.key as Parameters<typeof t>[0], (message.values ?? {}) as Parameters<typeof t>[1]);
    } catch {
      // Old and newer daemon records can outlive the catalog that produced them.
      title = t("operation.unexpected");
    }
    return [title, ...(message.details?.map(render) ?? [])].filter(Boolean).join("\n");
  };
  return { t, locale, render, rtl: locale === "ar" };
}
