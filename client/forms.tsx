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
  const [title, setTitle] = useState(item?.title ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [selected, setSelected] = useState(() => (item?.repos ?? []).map(repoChoice));
  const [adding, setAdding] = useState(false);
  const valid = selected.every(({ source, branch, valid }) => valid || (type === "backlog" && !("pending" in source)
    && item?.repos?.some((entry) => sameRepoSelection(entry, { ...source, target_branch: branch }))));
  const canSave = !!title.trim() && !adding && valid && (type === "backlog" || selected.length > 0);
  const selections = selected.map(({ source, branch }) => ({ ...source, target_branch: branch }));
  return <FormFrame footer={<>
    {type === "backlog" && item && <Button label="删除 Backlog" icon="Trash2" danger disabled={busy}
      onPress={() => submit({ kind: "delete-backlog", id: item.id })} />}
    <Button label={type === "create" ? "创建 TODO" : "保存 Backlog"} icon={type === "create" ? "Plus" : "Check"} primary disabled={busy || !canSave}
      onPress={() => submit(type === "create"
        ? { kind: "create", id, fromBacklog: Boolean(item), title, description, repos: selections }
        : { kind: "save-backlog", id: item?.id, title, description, repos: selections })} />
  </>}>
    <Field label="标题" value={title} onChange={setTitle} autoFocus />
    <Field label="描述" value={description} onChange={setDescription} multiline />
    <RepositoryPicker hostId={hostId} repos={repos} reposError={reposError} busy={busy}
      choices={selected} setChoices={setSelected} adding={adding} setAdding={setAdding} />
  </FormFrame>;
}

const providerNames: Record<string, string> = { codex: "Codex", claude: "Claude Code" };

export function StartForm({ task, hostId, busy, submit }: FormProps & { task: Task }) {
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
    queryKey: ["zootree", "detail", hostId, task.name, task.created_at], queryFn: () => getDetail({ name: task.name }),
  });
  useLogMessage(hostId, "client-provider", "available", "读取 provider 失败", error?.message ?? data?.error, status);
  useLogMessage(hostId, "client-profile", "profiles", "读取 Agent profiles 失败", profiles.error?.message, profiles.status);
  useLogMessage(hostId, "client-detail", `${task.created_at}:${task.name}`, "读取任务描述失败", detail.error?.message, detail.status);
  const defaultPrompt = detail.data ? taskPrompt(detail.data) : task.title;
  const value = prompt ?? defaultPrompt;
  const available = data?.providers.filter((provider) => provider.available) ?? [];
  const selectedProfile = profiles.data?.find((profile) => profile.id === profileId);
  const canStart = available.some((entry) => entry.provider === (profileId ? selectedProfile?.provider : provider))
    && (prompt !== null || !!detail.data) && !!value.trim();
  const first = useInitialFocus(!isPending && available.length > 0);
  return <FormFrame footer={<Button label="创建 worktree 并启动会话" icon="Play" primary disabled={busy || !canStart}
    onPress={() => submit({ kind: "start", ...workspaceTarget(task), ...(profileId ? { profileId } : { provider }), prompt: value })} />}>
    <Note>为任务创建 worktree，并在 Paseo 中开始原生会话。</Note>
    <Label bold>Paseo provider</Label>
    {isPending && <Label muted>正在读取当前主机的 provider…</Label>}
    {error && <Row><Label danger>{error.message}</Label><Button label="重试" onPress={() => void refetch()} /></Row>}
    {data?.error && <Label danger>{data.error}</Label>}
    {data && !data.error && !available.length && <Label muted>此主机暂无可用 provider。请在 Paseo 设置检查。</Label>}
    <Row>{available.map(({ provider: id }, index) => <Button key={id} elementRef={index === 0 ? first : undefined} label={providerNames[id] ?? id}
      selected={provider === id} onPress={() => { setProvider(id); setProfileId(""); }} />)}</Row>
    <Label bold>Agent profiles</Label>
    {profiles.isPending && <Label muted>正在读取当前主机的 profiles…</Label>}
    {profiles.error && <Row><Label danger>读取 Agent profiles 失败：{profiles.error.message}</Label>
      <Button label="重试读取 profiles" onPress={() => void profiles.refetch()} /></Row>}
    {profiles.data?.length === 0 && <Label muted>尚未保存 Agent profile，可在 Paseo 主机设置中添加。</Label>}
    <Row>{profiles.data?.map((profile) => {
      const enabled = available.some((entry) => entry.provider === profile.provider);
      return <Button key={profile.id} label={enabled ? profile.name : `${profile.name}（provider 不可用）`}
        selected={profileId === profile.id} disabled={!enabled}
        onPress={() => { setProfileId(profile.id); setProvider(""); }} />;
    })}</Row>
    {selectedProfile && <View style={{ gap: 4 }}>
      <Label muted>{providerNames[selectedProfile.provider] ?? selectedProfile.provider} · {selectedProfile.model || "默认模型"}</Label>
      {!!selectedProfile.notes && <Label muted>{selectedProfile.notes}</Label>}
    </View>}
    <Field label="启动 prompt" value={value} onChange={setPrompt} multiline hint="作为新会话的首条用户消息发送。" />
    {detail.isPending && prompt === null && <Label muted>正在读取完整任务描述…</Label>}
    {detail.error && <Row><Label danger>读取任务描述失败：{detail.error.message}</Label>
      <Button label="重试读取任务描述" onPress={() => void detail.refetch()} /></Row>}
    <Row><Button label="恢复任务内容" disabled={!detail.data || prompt === null} onPress={() => setPrompt(null)} /></Row>
  </FormFrame>;
}

export function DoneForm({ task, busy, submit }: FormProps & { task: Task }) {
  const first = useInitialFocus();
  const [strategy, setStrategy] = useState<Strategy>("squash");
  const [clean, setClean] = useState(true);
  const [push, setPush] = useState(false);
  const [force, setForce] = useState(false);
  const [repos, setRepos] = useState(() => task.repos.map((repo) => repo.name));
  const merging = repos.length > 0;
  return <FormFrame footer={<Button label={merging ? "合并并完成" : "仅完成任务"} icon={merging ? "GitMerge" : "Check"}
    primary disabled={busy} onPress={() => submit({
    kind: "done", ...workspaceTarget(task), strategy, clean, push: merging && push, force, repos,
  })} />}>
    <Label>将勾选仓库的任务分支合并到对应目标分支。全部不选时，仅完成任务。</Label>
    <Label bold>合并策略</Label>
    <Row>{(["squash", "rebase", "merge"] as const).map((choice) => <Button key={choice} elementRef={choice === "squash" ? first : undefined} label={choice}
      selected={choice === strategy} disabled={!merging} onPress={() => setStrategy(choice)} />)}</Row>
    <View style={{ gap: 4 }}>
      <Label bold>要合并的仓库（{repos.length}/{task.repos.length}）</Label>
      {task.repos.map((repo) => <Toggle key={repo.name} label={repo.name} value={repos.includes(repo.name)}
        hint={`目标分支：${repo.target_branch ?? "使用源仓库当前分支"}`}
        onChange={(checked) => setRepos((previous) => checked ? [...previous, repo.name] : previous.filter((name) => name !== repo.name))} />)}
    </View>
    <Toggle label="清理 worktree 并移除对应 Paseo 项目" value={clean} onChange={setClean}
      hint="清理范围包含全部仓库的 worktree，包括未勾选的仓库。" />
    <Label muted variant="small">保留 worktree 时保留 Paseo 项目；共享项目仅归档本任务工作区，会话历史保留。</Label>
    <Toggle label="推送目标分支" value={merging && push} disabled={!merging} onChange={setPush} />
    <Toggle label="强制继续（按 Zootree 的规则处理失败）" value={force} onChange={setForce} />
  </FormFrame>;
}

export function CancelForm({ task, busy, submit }: FormProps & { task: Task }) {
  const first = useInitialFocus();
  const [clean, setClean] = useState(true);
  return <FormFrame footer={<Button label="确认取消任务" icon="CircleSlash" danger disabled={busy}
    onPress={() => submit({ kind: "cancel", ...workspaceTarget(task), clean })} />}>
    <Note>取消后，任务分支的改动不会合入目标分支。</Note>
    <Toggle elementRef={first} label="清理 worktree 并移除对应 Paseo 项目" value={clean} onChange={setClean}
      hint="保留 worktree 时保留 Paseo 项目；共享项目仅归档本任务工作区，会话历史保留。" />
  </FormFrame>;
}

export function ReopenForm({ task, busy, submit }: FormProps & { task: Task }) {
  const first = useInitialFocus();
  const [showOptions, setShowOptions] = useState(false);
  const [from, setFrom] = useState("");
  const [overwrite, setOverwrite] = useState("");
  const overwriteRepos = overwrite.split("\n").map((line) => line.trim()).filter(Boolean);
  return <FormFrame footer={<Button label={overwriteRepos.length ? "预览恢复计划" : "确认重开任务"} icon="RotateCcw" primary disabled={busy} onPress={() => submit({
    kind: "reopen", ...workspaceTarget(task), from: from.split("\n").map((line) => line.trim()).filter(Boolean),
    overwrite: overwriteRepos, preview: overwriteRepos.length > 0,
  })} />}>
    <Note>恢复 worktree 并打开 Paseo 工作区。你可以在工作区里开始新会话。</Note>
    <Button elementRef={first} label={showOptions ? "收起恢复选项" : "显示恢复选项"} onPress={() => setShowOptions(!showOptions)} />
    {showOptions && <>
      <Field label="缺失分支的来源（current 或 仓库:分支，每行一项）" value={from} onChange={setFrom} multiline />
      <Field label="允许覆盖占用路径的仓库（每行一项）" value={overwrite} onChange={setOverwrite} multiline />
    </>}
  </FormFrame>;
}

export function Detail({ task }: { task: Task }) {
  const hostId = useContext(LogHost);
  const detail = useRpc(detailRpc);
  const { data, error, isPending, status } = useQuery({ queryKey: ["zootree", "detail", hostId, task.name, task.created_at], queryFn: () => detail({ name: task.name }) });
  useLogMessage(hostId, "client-detail", `${task.created_at}:${task.name}`, "读取任务描述失败", error?.message, status);
  return <View style={{ gap: 20 }}>
    <View style={{ gap: 8 }}><Label bold>描述</Label>
      {error ? <Note danger>{error.message}</Note> : <Label selectable muted={!data?.description}>{isPending ? "正在读取详情…" : data?.description || "暂无描述"}</Label>}
    </View>
    <View style={{ gap: 12 }}>
      <Property icon="Folder" label="工作区名" value={task.name} />
      <Property icon="FolderOpen" label="目录" value={task.workspace_dir} />
      <Property icon="GitBranch" label="任务分支" value={task.branch} />
    </View>
    <View style={{ gap: 10 }}><Label bold>仓库和目标分支</Label>
      {task.repos.map((repo) => <Property key={repo.name} icon="GitBranch" label={repo.name} value={repo.target_branch ?? "默认分支"} />)}
    </View>
  </View>;
}

function Property({ icon, label, value }: { icon: string; label: string; value: string }) {
  return <View style={{ gap: 4 }}>
    <Row><Glyph name={icon} muted size={14} /><Label muted variant="small">{label}</Label></Row>
    <Label mono selectable>{value}</Label>
  </View>;
}
