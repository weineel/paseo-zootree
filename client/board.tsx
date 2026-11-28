import { useRpc, type PluginScreenProps } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ScrollView, View } from "react-native";
import { actionRpc, boardRpc, dismissOperationRpc, stopOperationRpc, draftIdRpc, type Action, type Outcome } from "../shared/rpc.ts";
import { CancelForm, Detail, DoneForm, DraftForm, ReopenForm, StartForm, workspaceTarget, type Backlog, type Task } from "./forms.tsx";
import { Button, Label, Row, Theme, useColors } from "./ui.tsx";

type Dialog =
  | { type: "backlog"; item?: Backlog }
  | { type: "create"; id: string; item?: Backlog }
  | { type: "detail" | "done" | "cancel" | "start" | "reopen"; task: Task };
type Confirmation = { request: Action; result: Extract<Outcome, { state: "switches" | "uncommitted" | "preview" }>; id: string };

const columns = [
  { id: "backlog", title: "Backlog", dot: "#8b949e" },
  { id: "pending", title: "TODO", dot: "#7b8da6" },
  { id: "in_progress", title: "In Progress", dot: "#5488e8" },
  { id: "review", title: "In Review", dot: "#a77de2" },
  { id: "done", title: "Done", dot: "#389777" },
  { id: "canceled", title: "Cancel", dot: "#bf6564" },
] as const;

export function BoardScreen(props: PluginScreenProps & { openSettings: () => void }) {
  return <Theme.Provider value={props.theme}><BoardContent {...props} /></Theme.Provider>;
}

function BoardContent({ host, layout, navigation, openSettings }: PluginScreenProps & { openSettings: () => void }) {
  const c = useColors();
  const [boardWidth, setBoardWidth] = useState(0);
  const columnWidth = Math.max(layout.compact ? 176 : 132, Math.floor((boardWidth - 40) / columns.length));
  const read = useRpc(boardRpc);
  const act = useRpc(actionRpc);
  const newDraft = useRpc(draftIdRpc);
  const dismiss = useRpc(dismissOperationRpc);
  const stop = useRpc(stopOperationRpc);
  const query = useQuery({
    queryKey: ["zootree", "board", host.id], queryFn: () => read({}),
    refetchInterval: (current) => current.state.data?.operations.some((entry) => !entry.result) ? 700 : 3000,
  });
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const board = query.data;
  const renderError = error ?? query.error?.message;
  const unavailable = board?.diagnostics.error;
  const selectedOperation = board?.operations.find((entry) => entry.id === selected);
  const waiting = selected !== null && !selectedOperation?.result;
  const operations = board?.operations.filter((entry) => !entry.result || entry.id !== selected).slice(-6).reverse() ?? [];
  const changeDialog = (next: Dialog | null) => {
    setError(null);
    setNotice(null);
    setConfirmation(null);
    setSelected(null);
    setDialog(next);
  };
  const operate = async (fn: () => Promise<void>) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try { await fn(); } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  const createDraft = (item?: Backlog) => void operate(async () => {
    const id = item?.id ?? (await newDraft({})).id;
    changeDialog({ type: "create", item, id });
  });
  const acknowledge = (id: string) => {
    void dismiss({ id }).then(() => query.refetch()).catch((error) => setError(error.message));
  };
  const requestStop = (id: string) => void operate(async () => {
    await stop({ id });
    setNotice("已请求停止，正在等待 Zootree 的最终结果。");
    void query.refetch();
  });
  const submit = (request: Action) => void operate(async () => {
    const { id } = await newDraft({});
    const job = await act({ id, action: request });
    setConfirmation(null);
    setSelected(job.id);
    void query.refetch();
  });
  const handled = useRef<string | null>(null);
  useEffect(() => {
    const job = selectedOperation;
    const result = job?.result;
    if (!job || !result || handled.current === job.id) return;
    handled.current = job.id;
    setSelected(null);
    if (result.state === "switches" || result.state === "uncommitted" || result.state === "preview") {
      setConfirmation({ request: job.input, result, id: job.id });
      if ("name" in job.input) {
        const name = job.input.name;
        const task = board?.workspaces.find((task) => task.name === name);
        const kind = job.input.kind;
        if (task && (kind === "done" || kind === "cancel" || kind === "reopen")) setDialog({ type: kind, task });
      }
      return;
    }
    acknowledge(job.id);
    if (result.state === "error") {
      setError(result.message);
      return;
    }
    if (result.state === "observed") {
      setNotice(result.message);
      return;
    }
    if (result.state === "ok") {
      setDialog(null);
      if (result.warnings?.length) setNotice(result.warnings.join("\n"));
      if (result.agentId && navigation) navigation.openAgent({ agentId: result.agentId, serverId: host.id });
      else if (result.workspaceId && navigation) navigation.openWorkspace({ workspaceId: result.workspaceId, serverId: host.id });
    }
  }, [selectedOperation]);
  const confirm = () => {
    if (!confirmation) return;
    const { request, result, id } = confirmation;
    acknowledge(id);
    if (result.state === "switches" && request.kind === "done") {
      const switches = [...(request.switches ?? [])];
      for (const item of result.switches) {
        const index = switches.findIndex((approved) => approved.repo === item.repo);
        if (index < 0) switches.push(item);
        else switches[index] = item;
      }
      submit({ ...request, switches });
    }
    if (result.state === "uncommitted" && request.kind === "cancel") submit({ ...request, changes: result.changes });
    if (result.state === "preview" && request.kind === "reopen") submit({ ...request, preview: false });
  };
  const formProps = { busy: busy || waiting, submit };
  const dialogTitle = dialog?.type === "create" ? "创建 TODO"
    : dialog?.type === "backlog" ? dialog.item ? "编辑 Backlog" : "新建 Backlog"
    : dialog?.task.title;

  return <View style={{ flex: 1, backgroundColor: c.surface0, padding: layout.compact ? 12 : 20, gap: 12 }}>
    <Row>
      <View style={{ flex: 1, minWidth: 142, gap: 2 }}>
        <Label muted>{host.label}{board?.diagnostics.version ? ` · Zootree ${board.diagnostics.version}` : ""}</Label>
      </View>
      <Button label="刷新" onPress={() => void query.refetch()} />
      <Button label="插件设置" onPress={openSettings} />
      <Button label="新建 Backlog" disabled={busy || !!dialog} onPress={() => changeDialog({ type: "backlog" })} />
      <Button label="新建 TODO" primary disabled={busy || !!dialog || !board || !!unavailable} onPress={() => createDraft()} />
    </Row>
    {notice && <View accessibilityRole="alert"><Label>{notice}</Label></View>}
    {renderError && <View accessibilityRole="alert"><Label danger>{renderError}</Label></View>}
    {unavailable && <View accessibilityRole="alert" style={{ gap: 5, padding: 10, borderWidth: 1, borderColor: c.statusDanger, borderRadius: 8 }}>
      <Label bold>Zootree 不可用</Label>
      <Label danger>{unavailable}</Label>
      {board.diagnostics.path && <Label muted>{board.diagnostics.path}</Label>}
      {board.diagnostics.config && <Label muted>{board.diagnostics.config}</Label>}
    </View>}
    {query.isPending && <Label muted>正在读取看板…</Label>}
    {busy && <Label muted>正在提交操作…</Label>}
    {operations.length > 0 && !dialog && <View style={{ gap: 5 }}>
      {operations.map((entry) => <Row key={entry.id}>
        <Label muted>{"name" in entry.input ? entry.input.name : "看板操作"} · {
          entry.result ? "已结束" : entry.operationId ? `跟踪 ${entry.operationId}` : "处理中"
        }</Label>
        {!entry.result && entry.operationId && <Button label="请求停止" disabled={busy} onPress={() => requestStop(entry.id)} />}
        {entry.result && <Button label="查看结果" onPress={() => {
          handled.current = null;
          setSelected(entry.id);
        }} />}
      </Row>)}
    </View>}
    {dialog ? <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 18 }}>
      <View style={{ gap: 14, padding: 14, borderRadius: 10, borderWidth: 1, borderColor: c.border,
        backgroundColor: c.surface1, maxWidth: 740, width: "100%", alignSelf: "center" }}>
        <Row>
          <View style={{ flex: 1 }}><Label bold size={18}>{dialogTitle}</Label></View>
          <Button label="返回看板" disabled={busy} onPress={() => {
            if (confirmation) acknowledge(confirmation.id);
            changeDialog(null);
          }} />
        </Row>
        {waiting && <Row>
          <Label muted>{selectedOperation?.operationId ? `正在跟踪 ${selectedOperation.operationId}，可先返回看板` : "等待操作开始，可先返回看板"}</Label>
          {selectedOperation?.operationId && <Button label="请求停止" disabled={busy} onPress={() => requestStop(selectedOperation.id)} />}
        </Row>}
        {confirmation ? <View style={{ gap: 10 }}>
          <Label bold>{confirmation.result.state === "switches" ? "确认切换分支" : confirmation.result.state === "preview" ? "确认覆盖 worktree" : "确认丢弃未提交改动"}</Label>
          {confirmation.result.state === "switches"
            ? confirmation.result.switches.map((item) => <View key={item.repo} style={{ gap: 2 }}>
              <Label bold>{item.repo}</Label>
              <Label>当前分支 {item.current} → 目标分支 {item.target}</Label>
              <Label muted>待合入 {item.workspace_branch}</Label>
            </View>)
            : confirmation.result.state === "preview"
              ? <><Label danger>覆盖会删除所列路径内的未提交和未跟踪文件。</Label>
                {confirmation.result.lines.map((line, index) => <Label key={index}>{line}</Label>)}</>
              : <Label>继续会删除以下仓库中已确认的未提交改动。{confirmation.result.changes.map((change) => change.repo).join("、")}</Label>}
          <Row>
            <Button label="退出操作" disabled={busy} onPress={() => { acknowledge(confirmation.id); changeDialog(null); }} />
            <Button label={confirmation.result.state === "switches" ? "确认切换并继续" : confirmation.result.state === "preview" ? "确认覆盖并重开" : "确认丢弃并取消"}
              primary disabled={busy} onPress={confirm} />
          </Row>
        </View> : <>
          {dialog.type === "backlog" && <DraftForm {...formProps} type="backlog" item={dialog.item} id="" repos={[]} />}
          {dialog.type === "create" && <DraftForm {...formProps} type="create" item={dialog.item} id={dialog.id} repos={board?.repos ?? []} reposError={board?.reposError} />}
          {dialog.type === "start" && <StartForm {...formProps} task={dialog.task} />}
          {dialog.type === "done" && <DoneForm {...formProps} task={dialog.task} />}
          {dialog.type === "cancel" && <CancelForm {...formProps} task={dialog.task} />}
          {dialog.type === "reopen" && <ReopenForm {...formProps} task={dialog.task} />}
          {dialog.type === "detail" && <Detail task={dialog.task} />}
        </>}
      </View>
    </ScrollView> : board && <ScrollView horizontal style={{ flex: 1 }}
      onLayout={(event) => setBoardWidth(event.nativeEvent.layout.width)}
      contentContainerStyle={{ gap: 8, paddingBottom: 4 }}>
      {columns.map((column) => {
        const tasks = board.workspaces.filter((task) => (task.inReview ? "review" : task.status) === column.id);
        const items = column.id === "backlog" ? board.backlog : [];
        return <View key={column.id} testID={`zootree-column-${column.id}`}
          style={{ width: columnWidth, flexShrink: 0, borderRadius: 9, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface1 }}>
          <View style={{ padding: 10, flexDirection: "row", alignItems: "center", gap: 7, borderBottomWidth: 1, borderColor: c.border }}>
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: column.dot }} />
            <Label bold>{column.title}</Label>
            <Label muted>{items.length + tasks.length}</Label>
          </View>
          <ScrollView contentContainerStyle={{ padding: 7, gap: 7 }}>
            {items.map((item) => <View key={item.id} style={cardStyle(c)}>
              <Label bold>{item.title}</Label>
              {item.description && <Label muted>{item.description}</Label>}
              <Row>
                <Button label="编辑" disabled={busy} onPress={() => changeDialog({ type: "backlog", item })} />
                <Button label="移到 TODO" disabled={busy || !!unavailable} onPress={() => createDraft(item)} />
              </Row>
            </View>)}
            {tasks.map((task) => <TaskCard key={task.name} task={task} busy={busy || operations.some((job) => !job.result && "name" in job.input && job.input.name === task.name)} submit={submit} show={changeDialog} />)}
          </ScrollView>
        </View>;
      })}
    </ScrollView>}
  </View>;
}

function cardStyle(colors: ReturnType<typeof useColors>) {
  return { padding: 9, gap: 7, borderWidth: 1, borderRadius: 7, borderColor: colors.border, backgroundColor: colors.surface0 };
}

function TaskCard({ task, busy, submit, show }: {
  task: Task; busy: boolean; submit: (action: Action) => void; show: (dialog: Dialog) => void;
}) {
  const c = useColors();
  const target = workspaceTarget(task);
  const running = task.status === "in_progress";
  const archived = task.status === "done" || task.status === "canceled";
  const retryLabels = { launch: "重试 Paseo 会话", reopen: "重试打开工作区", archive: "重试归档工作区" };
  return <View style={cardStyle(c)} testID={`zootree-task-${task.name}`}>
    <Label bold>{task.title}</Label>
    {task.repos.map((repo) => <Label muted key={repo.name}>{repo.name} → {repo.target_branch ?? "默认分支"}</Label>)}
    <Row>
      <Button label="详情" disabled={busy} onPress={() => show({ type: "detail", task })} />
      {task.status === "pending" && <Button label="启动" primary disabled={busy} onPress={() => show({ type: "start", task })} />}
      {(running || task.workspaceId) && task.followUp !== "archive" &&
        <Button label="打开工作区" disabled={busy} onPress={() => submit({ kind: "open", ...target })} />}
      {task.followUp && <Button label={retryLabels[task.followUp]} disabled={busy}
        onPress={() => submit({ kind: "retry", ...target })} />}
      {running && <>
        <Button label={task.inReview ? "移回进行中" : "标记评审"} disabled={busy}
          onPress={() => submit({ kind: "review", ...target, value: !task.inReview })} />
        <Button label="完成" disabled={busy} onPress={() => show({ type: "done", task })} />
      </>}
      {archived
        ? <Button label="重开" disabled={busy} onPress={() => show({ type: "reopen", task })} />
        : <Button label="取消任务" disabled={busy} onPress={() => show({ type: "cancel", task })} />}
    </Row>
  </View>;
}
