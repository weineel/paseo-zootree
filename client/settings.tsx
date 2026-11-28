import { useRpc, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { SettingsAction, SettingsCard, SettingsSection, SettingsSelect } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import { boardRpc, skillProvider, skillRpc, type SkillProvider } from "../shared/rpc.ts";
import { Label, Surface, useUi } from "./ui.tsx";
import { tokens } from "./design-system.ts";

export function SettingsScreen({ theme, host, layout }: PluginSurfaceProps) {
  return <Surface theme={theme} layout={layout} fill={false}><SettingsContent key={host.id} hostId={host.id} /></Surface>;
}

function SettingsContent({ hostId }: { hostId: string }) {
  const ui = useUi();
  const [provider, setProvider] = useState<SkillProvider>("codex");
  const manage = useRpc(skillRpc);
  const board = useRpc(boardRpc);
  const cache = useQueryClient();
  const key = ["zootree", "skill", hostId, provider];
  const check = useQuery({ queryKey: key, queryFn: () => manage({ provider, install: false }) });
  const install = useMutation({
    mutationFn: (target: SkillProvider) => manage({ provider: target, install: true }),
    onSuccess: (result, target) => cache.setQueryData(["zootree", "skill", hostId, target], result),
  });
  const diagnostics = useQuery({
    queryKey: ["zootree", "board", hostId], queryFn: () => board({}), select: (result) => result.diagnostics,
  });
  const skill = check.data;
  return <View style={{ width: "100%", maxWidth: tokens.control.maxFormWidth, alignSelf: "center", paddingHorizontal: ui.compact ? tokens.space.md : 20, paddingVertical: tokens.space.lg, gap: tokens.space.section }}>
    <SettingsSection title="安装 Zootree 使用技能">
      <SettingsCard>
        <SettingsSelect label="Agent" value={provider} disabled={install.isPending}
          options={[{ value: "codex", label: "Codex" }, { value: "claude", label: "Claude Code" }]}
          onValueChange={(value) => { install.reset(); setProvider(skillProvider.parse(value)); }} />
        <SettingsAction label="官方 zootree-usage v0.2.3" hint={skill?.path}
          actionLabel="安装" disabled={install.isPending || check.isPending}
          onPress={() => install.mutate(provider)} />
      </SettingsCard>
      {check.isPending && <Label muted>正在检查 daemon 主机上的技能目录…</Label>}
      {skill && <Label danger={skill.status === "error" || skill.status === "conflict"}>{skill.message}</Label>}
      {(install.error || check.error) && <Label danger>{install.error?.message ?? check.error?.message}</Label>}
    </SettingsSection>
    <SettingsSection title="Zootree 连接">
      <SettingsCard>
        <SettingsAction label={diagnostics.data?.version ? `Zootree ${diagnostics.data.version}` : "检测 Zootree"}
          hint={diagnostics.data?.path ?? undefined} actionLabel="重新检测"
          onPress={() => void diagnostics.refetch()} />
      </SettingsCard>
      {diagnostics.data?.config && <Label muted>{diagnostics.data.config}</Label>}
      {(diagnostics.data?.error || diagnostics.error) && <Label danger>{diagnostics.data?.error ?? diagnostics.error?.message}</Label>}
    </SettingsSection>
  </View>;
}
