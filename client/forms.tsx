import { errorMessage, MessageError, msg } from "../shared/messages.ts";
import { useLocale } from "./i18n.ts";
import { usePaseo, useRpc } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { useContext, useState } from "react";
import { View } from "react-native";
import { detailRpc, sameRepoSelection, taskPrompt, type Action, type Board } from "../shared/rpc.ts";
import { LogHost, useLogMessage } from "./board-logs.ts";
import { tokens } from "./design-system.ts";
import { RepositoryPicker, repoChoice } from "./repository-picker.tsx";
import { Button, Field, FormFrame, Glyph, Label, Note, Row, Toggle, useInitialFocus } from "./ui.tsx";

export type Task = Board["workspaces"][number];
export type Backlog = Board["backlog"][number];
type FormProps = { hostId: string; busy: boolean; submit: (action: Action) => void };
type Strategy = Extract<Action, { kind: "done" }>["strategy"];

export function workspaceTarget(task: Task) {
  return { name: task.name, createdAt: task.created_at };
}

export function DraftForm({ type, item, id, repos, reposError, hostId, busy, submit }: FormProps & {
  type: "backlog" | "create"; item?: Backlog; id: string; repos: Board["repos"]; reposError?: string | null;
}) {
  const { t } = useLocale();
  const [title, setTitle] = useState(item?.title ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [selected, setSelected] = useState(() => (item?.repos ?? []).map(repoChoice));
  const [adding, setAdding] = useState(false);
  const valid = selected.every(({ source, branch, valid }) => valid || (type === "backlog" && !("pending" in source)
    && item?.repos?.some((entry) => sameRepoSelection(entry, { ...source, target_branch: branch }))));
  const canSave = !!title.trim() && !adding && valid && (type === "backlog" || selected.length > 0);
  const selections = selected.map(({ source, branch }) => ({ ...source, target_branch: branch }));
  return <FormFrame footer={<>
    {type === "backlog" && item && <Button label={t("action.deleteBacklog")} icon="Trash2" danger disabled={busy}
      onPress={() => submit({ kind: "delete-backlog", id: item.id })} />}
    <Button label={type === "create" ? t("action.create") : t("action.saveBacklog")} icon={type === "create" ? "Plus" : "Check"} primary disabled={busy || !canSave}
      onPress={() => submit(type === "create"
        ? { kind: "create", id, fromBacklog: Boolean(item), title, description, repos: selections }
        : { kind: "save-backlog", id: item?.id, title, description, repos: selections })} />
  </>}>
    <Field label={t("detail.taskTitle")} value={title} onChange={setTitle} autoFocus />
    <Field label={t("detail.description")} value={description} onChange={setDescription} multiline />
    <RepositoryPicker hostId={hostId} repos={repos} reposError={reposError} busy={busy}
      choices={selected} setChoices={setSelected} adding={adding} setAdding={setAdding} />
  </FormFrame>;
}

const providerNames: Record<string, string> = { codex: "Codex", claude: "Claude Code" };

export function StartForm({ task, hostId, busy, submit }: FormProps & { task: Task }) {
  const { t, render } = useLocale();
  const paseo = usePaseo();
  const getDetail = useRpc(detailRpc);
  const [provider, setProvider] = useState("");
  const [profileId, setProfileId] = useState("");
  const [prompt, setPrompt] = useState<string | null>(null);
  const { data, error, isPending, refetch, status } = useQuery({
    queryKey: ["zootree", "providers", hostId], queryFn: () => paseo.providers.listAvailable(),
  });
  const profiles = useQuery({
    queryKey: ["zootree", "agent-profiles", hostId], queryFn: async () => (await paseo.config.get()).config.agentProfiles ?? [],
  });
  const detail = useQuery({
    queryKey: ["zootree", "detail", hostId, task.name, task.created_at], queryFn: async () => {
      const result = await getDetail({ name: task.name });
      if ("error" in result) throw new MessageError(result.error);
      return result;
    },
  });
  useLogMessage(hostId, "client-provider", "available", msg("launch.providersFailed"), error?.message ?? data?.error, status);
  useLogMessage(hostId, "client-profile", "profiles", msg("launch.profilesFailed"), profiles.error?.message, profiles.status);
  useLogMessage(hostId, "client-detail", `${task.created_at}:${task.name}`, msg("launch.descriptionFailed"), detail.error && errorMessage(detail.error), detail.status);
  const defaultPrompt = detail.data ? taskPrompt(detail.data) : task.title;
  const value = prompt ?? defaultPrompt;
  const available = data?.providers.filter((provider) => provider.available) ?? [];
  const selectedProfile = profiles.data?.find((profile) => profile.id === profileId);
  const canStart = available.some((entry) => entry.provider === (profileId ? selectedProfile?.provider : provider))
    && (prompt !== null || !!detail.data) && !!value.trim();
  const first = useInitialFocus(!isPending && available.length > 0);
  return <FormFrame footer={<Button label={t("launch.submit")} icon="Play" primary disabled={busy || !canStart}
    onPress={() => submit({ kind: "start", ...workspaceTarget(task), ...(profileId ? { profileId } : { provider }), prompt: value })} />}>
    <Note>{t("launch.hint")}</Note>
    <Label bold>{t("launch.provider")}</Label>
    {isPending && <Label muted>{t("launch.loadingProviders")}</Label>}
    {error && <Row><Label danger>{error.message}</Label><Button label={t("common.retry")} onPress={() => void refetch()} /></Row>}
    {data?.error && <Label danger>{data.error}</Label>}
    {data && !data.error && !available.length && <Label muted>{t("launch.noProviders")}</Label>}
    <Row>{available.map(({ provider: id }, index) => <Button key={id} elementRef={index === 0 ? first : undefined} label={providerNames[id] ?? id}
      selected={provider === id} onPress={() => { setProvider(id); setProfileId(""); }} />)}</Row>
    <Label bold>{t("launch.profile")}</Label>
    {profiles.isPending && <Label muted>{t("launch.loadingProfiles")}</Label>}
    {profiles.error && <Row><Label danger>{t("launch.profilesFailedDetail", { detail: profiles.error.message })}</Label>
      <Button label={t("launch.retryProfiles")} onPress={() => void profiles.refetch()} /></Row>}
    {profiles.data?.length === 0 && <Label muted>{t("launch.noProfiles")}</Label>}
    <Row>{profiles.data?.map((profile) => {
      const enabled = available.some((entry) => entry.provider === profile.provider);
      return <Button key={profile.id} label={enabled ? profile.name : t("launch.profileUnavailable", { profile: profile.name })}
        selected={profileId === profile.id} disabled={!enabled}
        onPress={() => { setProfileId(profile.id); setProvider(""); }} />;
    })}</Row>
    {selectedProfile && <View style={{ gap: 4 }}>
      <Label muted>{providerNames[selectedProfile.provider] ?? selectedProfile.provider} · {selectedProfile.model || t("launch.defaultModel")}</Label>
      {!!selectedProfile.notes && <Label muted>{selectedProfile.notes}</Label>}
    </View>}
    <Field label={t("launch.prompt")} value={value} onChange={setPrompt} multiline hint={t("launch.promptHint")} />
    {detail.isPending && prompt === null && <Label muted>{t("launch.loadingDescription")}</Label>}
    {detail.error && <Row><Label danger>{t("launch.descriptionFailedDetail", { detail: render(errorMessage(detail.error)) })}</Label>
      <Button label={t("launch.retryDescription")} onPress={() => void detail.refetch()} /></Row>}
    <Row><Button label={t("launch.restorePrompt")} disabled={!detail.data || prompt === null} onPress={() => setPrompt(null)} /></Row>
  </FormFrame>;
}

export function DoneForm({ task, busy, submit }: FormProps & { task: Task }) {
  const { t } = useLocale();
  const first = useInitialFocus();
  const [strategy, setStrategy] = useState<Strategy>("squash");
  const [clean, setClean] = useState(true);
  const [push, setPush] = useState(false);
  const [force, setForce] = useState(false);
  const [repos, setRepos] = useState(() => task.repos.map((repo) => repo.name));
  const merging = repos.length > 0;
  return <FormFrame footer={<Button label={merging ? t("finish.merge") : t("finish.noMerge")} icon={merging ? "GitMerge" : "Check"}
    primary disabled={busy} onPress={() => submit({
    kind: "done", ...workspaceTarget(task), strategy, clean, push: merging && push, force, repos,
  })} />}>
    <Label>{t("finish.hint")}</Label>
    <Label bold>{t("finish.strategy")}</Label>
    <Row>{(["squash", "rebase", "merge"] as const).map((choice) => <Button key={choice} elementRef={choice === "squash" ? first : undefined} label={t(`finish.strategy_${choice}`)}
      selected={choice === strategy} disabled={!merging} onPress={() => setStrategy(choice)} />)}</Row>
    <View style={{ gap: 4 }}>
      <Label bold>{t("finish.mergeRepos", { selected: repos.length, total: task.repos.length })}</Label>
      {task.repos.map((repo) => <Toggle key={repo.name} label={repo.name} value={repos.includes(repo.name)}
        hint={t("repo.targetHint", { branch: repo.target_branch ?? t("repo.useCurrent") })}
        onChange={(checked) => setRepos((previous) => checked ? [...previous, repo.name] : previous.filter((name) => name !== repo.name))} />)}
    </View>
    <Toggle label={t("cleanup.toggle")} value={clean} onChange={setClean}
      hint={t("cleanup.scope")} />
    <Label muted variant="small">{t("cleanup.retention")}</Label>
    <Toggle label={t("finish.push")} value={merging && push} disabled={!merging} onChange={setPush} />
    <Toggle label={t("finish.force")} value={force} onChange={setForce} />
  </FormFrame>;
}

export function CancelForm({ task, busy, submit }: FormProps & { task: Task }) {
  const { t } = useLocale();
  const first = useInitialFocus();
  const [clean, setClean] = useState(true);
  return <FormFrame footer={<Button label={t("cancel.submit")} icon="CircleSlash" danger disabled={busy}
    onPress={() => submit({ kind: "cancel", ...workspaceTarget(task), clean })} />}>
    <Note>{t("cancel.hint")}</Note>
    <Toggle elementRef={first} label={t("cleanup.toggle")} value={clean} onChange={setClean}
      hint={t("cleanup.retention")} />
  </FormFrame>;
}

export function ReopenForm({ task, busy, submit }: FormProps & { task: Task }) {
  const { t } = useLocale();
  const first = useInitialFocus();
  const [showOptions, setShowOptions] = useState(false);
  const [from, setFrom] = useState("");
  const [overwrite, setOverwrite] = useState("");
  const overwriteRepos = overwrite.split("\n").map((line) => line.trim()).filter(Boolean);
  return <FormFrame footer={<Button label={overwriteRepos.length ? t("reopen.preview") : t("reopen.submit")} icon="RotateCcw" primary disabled={busy} onPress={() => submit({
    kind: "reopen", ...workspaceTarget(task), from: from.split("\n").map((line) => line.trim()).filter(Boolean),
    overwrite: overwriteRepos, preview: overwriteRepos.length > 0,
  })} />}>
    <Note>{t("reopen.hint")}</Note>
    <Button elementRef={first} label={showOptions ? t("reopen.hideOptions") : t("reopen.showOptions")} onPress={() => setShowOptions(!showOptions)} />
    {showOptions && <>
      <Field label={t("reopen.source", { current: "current" })} value={from} onChange={setFrom} multiline />
      <Field label={t("reopen.overwrite")} value={overwrite} onChange={setOverwrite} multiline />
    </>}
  </FormFrame>;
}

export function Detail({ task }: { task: Task }) {
  const { t, render } = useLocale();
  const hostId = useContext(LogHost);
  const detail = useRpc(detailRpc);
  const { data, error, isPending, status } = useQuery({ queryKey: ["zootree", "detail", hostId, task.name, task.created_at], queryFn: async () => {
    const result = await detail({ name: task.name });
    if ("error" in result) throw new MessageError(result.error);
    return result;
  } });
  useLogMessage(hostId, "client-detail", `${task.created_at}:${task.name}`, msg("launch.descriptionFailed"), error && errorMessage(error), status);
  return <View style={{ gap: 20 }}>
    <View style={{ gap: 8 }}><Label bold>{t("detail.description")}</Label>
      {error ? <Note danger>{render(errorMessage(error))}</Note> : <Label selectable muted={!data?.description}>{isPending ? t("detail.loading") : data?.description || t("detail.noDescription")}</Label>}
    </View>
    <View style={{ gap: 12 }}>
      <Property icon="Folder" label={t("detail.workspaceName")} value={task.name} />
      <Property icon="FolderOpen" label={t("detail.directory")} value={task.workspace_dir} />
      <Property icon="GitBranch" label={t("detail.taskBranch")} value={task.branch} />
    </View>
    <View style={{ gap: 10 }}><Label bold>{t("repo.fields")}</Label>
      {task.repos.map((repo) => <Property key={repo.name} icon="GitBranch" label={repo.name} value={repo.target_branch ?? t("repo.defaultBranch")} />)}
    </View>
  </View>;
}

function Property({ icon, label, value }: { icon: string; label: string; value: string }) {
  return <View style={{ gap: 4 }}>
    <Row><Glyph name={icon} muted size={14} /><Label muted variant="small">{label}</Label></Row>
    <Label mono selectable>{value}</Label>
  </View>;
}
