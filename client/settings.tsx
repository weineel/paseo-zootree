import { useRpc, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { ScrollView, SettingsAction, SettingsCard, SettingsSection, SettingsSelect } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import { boardRpc, skillProvider, skillRpc, type SkillProvider } from "../shared/rpc.ts";
import { Button, Label, Row, Surface, useUi } from "./ui.tsx";
import { tokens } from "./design-system.ts";
import { RepoSettings } from "./repo-settings.tsx";

export function SettingsScreen({ theme, host, layout }: PluginSurfaceProps) {
  return <Surface theme={theme} layout={layout}><SettingsContent key={host.id} hostId={host.id} /></Surface>;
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
  const snapshot = useQuery({
    queryKey: ["zootree", "board", hostId], queryFn: () => board({}), refetchInterval: 3000,
  });
  const skill = check.data;
  const diagnostics = snapshot.data?.diagnostics;
  return <ScrollView style={{ flex: 1, minHeight: 0 }} keyboardShouldPersistTaps="handled"
    contentContainerStyle={{ paddingHorizontal: ui.compact ? tokens.space.md : 20, paddingVertical: tokens.space.lg }}>
    <View style={{ width: "100%", maxWidth: tokens.control.maxFormWidth, alignSelf: "center", gap: tokens.space.section }}>
      <RepoSettings hostId={hostId} board={snapshot.data} loading={snapshot.isPending} refreshing={snapshot.isFetching}
        error={snapshot.error} refresh={() => snapshot.refetch()} />
      <SettingsSection title="Agent 技能">
        <View style={{ gap: tokens.space.md }}>
          <Label muted variant="small">为 Agent 安装官方技能，以使用 Zootree 管理工作区。</Label>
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
          {check.error && <Row><Button label="重试检查技能" disabled={check.isFetching} onPress={() => void check.refetch()} /></Row>}
        </View>
      </SettingsSection>
      <SettingsSection title="连接状态">
        <View style={{ gap: tokens.space.md }}>
          <SettingsCard>
            <SettingsAction label={diagnostics?.version ? `Zootree ${diagnostics.version}` : "检测 Zootree"}
              hint={snapshot.isPending ? "正在检测当前 daemon 主机…" : diagnostics?.error ? "连接异常" : "当前 daemon 主机"}
              actionLabel="重新检测" disabled={snapshot.isFetching} onPress={() => void snapshot.refetch()} />
            <View style={{ padding: 8, gap: 10 }}>
              {diagnostics?.path && <View style={{ gap: 3 }}><Label muted variant="small">可执行文件</Label>
                <Label mono variant="small" selectable>{diagnostics.path}</Label></View>}
              {diagnostics?.config && <View style={{ gap: 3 }}><Label muted variant="small">配置文件</Label>
                <Label mono variant="small" selectable>{diagnostics.config}</Label></View>}
            </View>
          </SettingsCard>
          {(diagnostics?.error || snapshot.error) && <Label danger>{diagnostics?.error ?? snapshot.error?.message}</Label>}
        </View>
      </SettingsSection>
    </View>
  </ScrollView>;
}
