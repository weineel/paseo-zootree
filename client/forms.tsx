import { usePaseo, useRpc } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import { branchesRpc, detailRpc, type Action, type Board } from "../shared/rpc.ts";
import { Button, Field, Label, Row, Toggle, useColors } from "./ui.tsx";

export type Task = Board["workspaces"][number];
export type Backlog = Board["backlog"][number];
type FormProps = { busy: boolean; submit: (action: Action) => void };
type Strategy = Extract<Action, { kind: "done" }>["strategy"];
type Repositories = Extract<Action, { kind: "create" }>["repos"];

export function workspaceTarget(task: Task) {
  return { name: task.name, createdAt: task.created_at };
}

export function DraftForm({ type, item, id, repos, reposError, busy, submit }: FormProps & {
  type: "backlog" | "create"; item?: Backlog; id: string; repos: Board["repos"]; reposError?: string | null;
}) {
  const [title, setTitle] = useState(item?.title ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [selected, setSelected] = useState<Repositories>([]);
  const canSave = !!title.trim() && (type === "backlog" || (selected.length > 0 && selected.every((repo) => repo.target_branch)));
  function setBranch(name: string, value: string | null) {
    setSelected((previous) => {
      const remaining = previous.filter((repo) => repo.name !== name);
      return value === null ? remaining : [...remaining, { name, target_branch: value }];
    });
  }
  return <View style={{ gap: 12 }}>
    <Field label="标题" value={title} onChange={setTitle} />
    <Field label="描述" value={description} onChange={setDescription} multiline />
    {type === "create" && <>
      <Label bold>仓库和目标分支</Label>
      {reposError ? <Label danger>{reposError}</Label> : repos.length === 0 && <Label muted>使用 Zootree CLI 登记仓库后，刷新看板。</Label>}
      {repos.map((repo) => <RepoPicker key={repo.name} repo={repo}
        selected={selected.find((entry) => entry.name === repo.name)?.target_branch}
        setBranch={(branch) => setBranch(repo.name, branch)} />)}
    </>}
    <Row>
      <Button label={type === "create" ? "创建 TODO" : "保存 Backlog"} primary disabled={busy || !canSave}
        onPress={() => submit(type === "create"
          ? { kind: "create", id, fromBacklog: Boolean(item), title, description, repos: selected }
          : { kind: "save-backlog", id: item?.id, title, description })} />
      {type === "backlog" && item && <Button label="删除 Backlog" disabled={busy}
        onPress={() => submit({ kind: "delete-backlog", id: item.id })} />}
    </Row>
  </View>;
}

function RepoPicker({ repo, selected, setBranch }: {
  repo: Board["repos"][number]; selected?: string; setBranch: (branch: string | null) => void;
}) {
  const getBranches = useRpc(branchesRpc);
  const c = useColors();
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState(false);
  const { data, error, isPending, refetch } = useQuery({
    queryKey: ["zootree", "branches", repo.name, repo.path], queryFn: () => getBranches({ name: repo.name }),
    enabled: selected !== undefined, staleTime: 10_000,
  });
  const branch = (data?.branches.includes(selected ?? "") ? selected : "") || "";
  const matches = data?.branches.filter((branch) => branch.toLowerCase().includes(search.toLowerCase())) ?? [];
  return <View style={{ gap: 7, padding: 10, borderWidth: 1, borderColor: c.border, borderRadius: 8 }}>
    <Toggle label={repo.name} value={selected !== undefined} onChange={(checked) => {
      setBranch(checked ? "" : null);
      setExpanded(checked);
      setSearch("");
    }} />
    {selected !== undefined && <>
      {isPending ? <Label muted>正在读取本地分支…</Label> : null}
      {(error || data?.error) && <Row>
        <Label danger>{error?.message ?? data?.error}</Label>
        <Button label="重试读取分支" onPress={() => void refetch()} />
      </Row>}
      {data && !data.error && <>
        <Button label={branch ? `${repo.name} · ${branch}` : `选择 ${repo.name} 的目标分支`}
          onPress={() => setExpanded(!expanded)} />
        {expanded && <>
          {data.branches.length > 8 && <Field label={`搜索 ${repo.name} 的分支`} value={search} onChange={setSearch} />}
          <Row>
            {matches.slice(0, 24).map((name) => <Button key={name} label={`${repo.name} → ${name}`}
              selected={name === branch} onPress={() => { setBranch(name); setExpanded(false); }} />)}
          </Row>
          {!matches.length && <Label muted>没有匹配的本地分支。</Label>}
          {matches.length > 24 && <Label muted>输入分支名称以缩小范围。</Label>}
        </>}
      </>}
    </>}
  </View>;
}

const providerNames: Record<string, string> = { codex: "Codex", claude: "Claude Code" };

export function StartForm({ task, busy, submit }: FormProps & { task: Task }) {
  const paseo = usePaseo();
  const [provider, setProvider] = useState("");
  const { data, error, isPending, refetch } = useQuery({
    queryKey: ["zootree", "providers"], queryFn: () => paseo.providers.listAvailable(),
  });
  const available = data?.providers.filter((provider) => provider.available) ?? [];
  return <View style={{ gap: 9 }}>
    <Label bold>Paseo provider</Label>
    {isPending && <Label muted>正在读取当前主机的 provider…</Label>}
    {error && <Row><Label danger>{error.message}</Label><Button label="重试" onPress={() => void refetch()} /></Row>}
    {data?.error && <Label danger>{data.error}</Label>}
    {data && !data.error && !available.length && <Label muted>此主机暂无可用 provider。请在 Paseo 设置检查。</Label>}
    <Row>{available.map(({ provider: id }) => <Button key={id} label={providerNames[id] ?? id}
      selected={provider === id} onPress={() => setProvider(id)} />)}</Row>
    <Button label="创建 worktree 并启动会话" primary disabled={busy || !available.some((p) => p.provider === provider)}
      onPress={() => submit({ kind: "start", ...workspaceTarget(task), provider })} />
  </View>;
}

export function DoneForm({ task, busy, submit }: FormProps & { task: Task }) {
  const [strategy, setStrategy] = useState<Strategy>("squash");
  const [clean, setClean] = useState(true);
  const [push, setPush] = useState(false);
  const [force, setForce] = useState(false);
  return <View style={{ gap: 9 }}>
    <Label>将各仓库的任务分支合并到所选目标分支。</Label>
    <Label bold>合并策略</Label>
    <Row>{(["squash", "rebase", "merge"] as const).map((choice) => <Button key={choice} label={choice}
      selected={choice === strategy} onPress={() => setStrategy(choice)} />)}</Row>
    <Toggle label="清理 worktree 并归档 Paseo 工作区" value={clean} onChange={setClean} />
    <Toggle label="推送目标分支" value={push} onChange={setPush} />
    <Toggle label="强制继续（按 Zootree 的规则处理失败）" value={force} onChange={setForce} />
    <Button label="合并并完成" primary disabled={busy} onPress={() => submit({
      kind: "done", ...workspaceTarget(task), strategy, clean, push, force,
    })} />
  </View>;
}

export function CancelForm({ task, busy, submit }: FormProps & { task: Task }) {
  const [clean, setClean] = useState(true);
  return <View style={{ gap: 9 }}>
    <Label>取消后，任务分支的改动不会合入目标分支。</Label>
    <Toggle label="清理 worktree 并归档 Paseo 工作区" value={clean} onChange={setClean} />
    <Button label="确认取消任务" primary disabled={busy}
      onPress={() => submit({ kind: "cancel", ...workspaceTarget(task), clean })} />
  </View>;
}

export function ReopenForm({ task, busy, submit }: FormProps & { task: Task }) {
  const [showOptions, setShowOptions] = useState(false);
  const [from, setFrom] = useState("");
  const [overwrite, setOverwrite] = useState("");
  const overwriteRepos = overwrite.split("\n").map((line) => line.trim()).filter(Boolean);
  return <View style={{ gap: 9 }}>
    <Label>恢复 worktree 并打开 Paseo 工作区。你可以在工作区里开始新会话。</Label>
    <Button label={showOptions ? "收起恢复选项" : "显示恢复选项"} onPress={() => setShowOptions(!showOptions)} />
    {showOptions && <>
      <Field label="缺失分支的来源（current 或 仓库:分支，每行一项）" value={from} onChange={setFrom} multiline />
      <Field label="允许覆盖占用路径的仓库（每行一项）" value={overwrite} onChange={setOverwrite} multiline />
    </>}
    <Button label={overwriteRepos.length ? "预览恢复计划" : "确认重开任务"} primary disabled={busy} onPress={() => submit({
      kind: "reopen", ...workspaceTarget(task), from: from.split("\n").map((line) => line.trim()).filter(Boolean),
      overwrite: overwriteRepos, preview: overwriteRepos.length > 0,
    })} />
  </View>;
}

export function Detail({ task }: { task: Task }) {
  const detail = useRpc(detailRpc);
  const { data, error } = useQuery({ queryKey: ["zootree", "detail", task.name], queryFn: () => detail({ name: task.name }) });
  return <View style={{ gap: 9 }}>
    {error ? <Label danger>{error.message}</Label> : <Label>{data?.description || "暂无描述"}</Label>}
    <Label muted>{task.name}</Label>
    <Label>{task.workspace_dir}</Label>
    <Label>任务分支 · {task.branch}</Label>
    {task.repos.map((repo) => <Label key={repo.name}>{repo.name} → {repo.target_branch ?? "默认分支"}</Label>)}
  </View>;
}
