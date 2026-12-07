import { msg } from "../shared/messages.ts";
import { useLocale } from "./i18n.ts";
import { useRpc, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { SettingsAction, SettingsCard, SettingsSection, SettingsSelect } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import { boardRpc, skillProvider, skillRpc, type SkillProvider } from "../shared/rpc.ts";
import { Button, Label, Row, Surface } from "./ui.tsx";
import { useLogMessage } from "./board-logs.ts";
import { tokens } from "./design-system.ts";
import { RepoSettings } from "./repo-settings.tsx";

export function SettingsScreen({ theme, host, layout }: PluginSurfaceProps) {
  return <Surface theme={theme} layout={layout} fill={false}><SettingsContent key={host.id} hostId={host.id} /></Surface>;
}

function SettingsContent({ hostId }: { hostId: string }) {
  const { t, render } = useLocale();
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
  useLogMessage(hostId, "client-skill", provider, msg("skill.operationFailed"), install.error?.message ?? check.error?.message,
    install.isPending || check.isPending ? "pending" : install.isError || check.isError ? "error" : check.status);
  useLogMessage(hostId, "client-skill-result", `${provider}:${skill?.status ?? "pending"}`, msg("skill.section"), skill?.message, check.status,
    skill?.status === "error" ? "error" : skill?.status === "conflict" ? "warning" : "info", false);
  return <>
    <RepoSettings hostId={hostId} board={snapshot.data} loading={snapshot.isPending} refreshing={snapshot.isFetching}
      error={snapshot.error} refresh={() => snapshot.refetch()} />
    <SettingsSection title={t("skill.section")}>
      <View style={{ gap: tokens.space.md }}>
        <Label muted variant="small">{t("skill.hint")}</Label>
        <SettingsCard testID="zootree-skill-settings-card">
          <SettingsSelect label={t("skill.agent")} value={provider} disabled={install.isPending}
            options={[{ value: "codex", label: "Codex" }, { value: "claude", label: "Claude Code" }]}
            onValueChange={(value) => { install.reset(); setProvider(skillProvider.parse(value)); }} />
          <SettingsAction label={t("skill.official")} hint={skill?.path}
            actionLabel={t("common.install")} disabled={install.isPending || check.isPending}
            onPress={() => install.mutate(provider)} />
        </SettingsCard>
        {check.isPending && <Label muted>{t("skill.checking")}</Label>}
        {skill && <Label danger={skill.status === "error" || skill.status === "conflict"}>{render(skill.message)}</Label>}
        {(install.error || check.error) && <Label danger>{install.error?.message ?? check.error?.message}</Label>}
        {check.error && <Row><Button label={t("skill.retryCheck")} disabled={check.isFetching} onPress={() => void check.refetch()} /></Row>}
      </View>
    </SettingsSection>
    <SettingsSection title={t("connection.section")}>
      <View style={{ gap: tokens.space.md }}>
        <SettingsCard testID="zootree-connection-settings-card">
          <SettingsAction label={diagnostics?.version ? `Zootree ${diagnostics.version}` : t("connection.check")}
            hint={snapshot.isPending ? t("connection.checking") : diagnostics?.error ? t("connection.problem") : t("connection.host")}
            actionLabel={t("connection.recheck")} disabled={snapshot.isFetching} onPress={() => void snapshot.refetch()} />
          {(diagnostics?.path || diagnostics?.config) && <View style={{ paddingHorizontal: tokens.space.lg, paddingVertical: tokens.space.sm, gap: tokens.space.sm }}>
            {diagnostics?.path && <View style={{ gap: 3 }}><Label muted variant="small">{t("connection.binary")}</Label>
              <Label mono variant="small" selectable>{diagnostics.path}</Label></View>}
            {diagnostics?.config && <View style={{ gap: 3 }}><Label muted variant="small">{t("connection.config")}</Label>
              <Label mono variant="small" selectable>{diagnostics.config}</Label></View>}
          </View>}
        </SettingsCard>
        {(diagnostics?.error || snapshot.error) && <Label danger>{render(diagnostics?.error ?? snapshot.error?.message)}</Label>}
      </View>
    </SettingsSection>
  </>;
}
