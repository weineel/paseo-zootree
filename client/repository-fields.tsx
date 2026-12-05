import { useState } from "react";
import { View } from "react-native";
import { name as repoName } from "../shared/rpc.ts";
import { tokens } from "./design-system.ts";
import { Field, Label } from "./ui.tsx";

export function directoryName(path: string) {
  return path.trim().replace(/[\\/]+$/, "").split(/[\\/]/).at(-1) ?? "";
}

export function useRepositoryInput() {
  const [path, setPath] = useState("");
  const [customName, setName] = useState<string>();
  const name = customName ?? directoryName(path);
  const trimmed = name.trim();
  const error = trimmed && !repoName.safeParse(trimmed).success ? "名称只能包含英文字母、数字、连字符和下划线。" : undefined;
  return {
    path, name, setPath, setName, error,
    value: !path.trim() || error ? undefined : { path: path.trim(), ...(trimmed ? { name: trimmed } : {}) },
    reset: () => { setPath(""); setName(undefined); },
  };
}

export function RepositoryFields({ input, busy }: { input: ReturnType<typeof useRepositoryInput>; busy: boolean }) {
  return <>
    <Label muted>填写当前 daemon 主机上的 Git 仓库路径。</Label>
    <View pointerEvents={busy ? "none" : "auto"} style={{ gap: tokens.space.lg }}>
      <Field label="Git 仓库路径" value={input.path} autoFocus onChange={input.setPath} hint="支持绝对路径或 ~/ 开头的路径。" />
      <Field label="仓库名称" value={input.name} onChange={input.setName} hint="默认使用目录名，可修改。" error={input.error} />
    </View>
  </>;
}
