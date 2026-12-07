import { useLocale } from "./i18n.ts";
import { useState } from "react";
import { View } from "react-native";
import { name as repoName } from "../shared/rpc.ts";
import { tokens } from "./design-system.ts";
import { Field, Label } from "./ui.tsx";

export function directoryName(path: string) {
  return path.trim().replace(/[\\/]+$/, "").split(/[\\/]/).at(-1) ?? "";
}

export function useRepositoryInput() {
  const { t } = useLocale();
  const [path, setPath] = useState("");
  const [customName, setName] = useState<string>();
  const name = customName ?? directoryName(path);
  const trimmed = name.trim();
  const error = trimmed && !repoName.safeParse(trimmed).success ? t("repo.invalidName") : undefined;
  return {
    path, name, setPath, setName, error,
    value: !path.trim() || error ? undefined : { path: path.trim(), ...(trimmed ? { name: trimmed } : {}) },
    reset: () => { setPath(""); setName(undefined); },
  };
}

export function RepositoryFields({ input, busy }: { input: ReturnType<typeof useRepositoryInput>; busy: boolean }) {
  const { t } = useLocale();
  return <>
    <Label muted>{t("repo.pathInstruction")}</Label>
    <View pointerEvents={busy ? "none" : "auto"} style={{ gap: tokens.space.lg }}>
      <Field label={t("repo.path")} value={input.path} autoFocus onChange={input.setPath} hint={t("repo.pathHint")} />
      <Field label={t("repo.name")} value={input.name} onChange={input.setName} hint={t("repo.nameHint")} error={input.error} />
    </View>
  </>;
}
