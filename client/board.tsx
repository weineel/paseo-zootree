import { useRpc, type PluginScreenProps } from "@getpaseo/plugin/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { BackHandler, Keyboard, View } from "react-native";
import { actionRpc, boardRpc, dismissOperationRpc, stopOperationRpc, draftIdRpc, type Action, type Board, type BoardOperation } from "../shared/rpc.ts";
import { CancelForm, DoneForm, DraftForm, ReopenForm, StartForm, workspaceTarget } from "./forms.tsx";
import { confirmedRequest, isOperationConfirmation, type Backlog, type Card, type Confirmation, type Task } from "./layout-model.ts";
import { BoardView, type CardAction } from "./board-view.tsx";
import { Button, FormFrame, FormModal, Label, Note, Surface, useColors, useInitialFocus } from "./ui.tsx";
import { webDocument, type KeyInput } from "./web.ts";

export type Dialog =
  | { type: "backlog"; item?: Backlog }
  | { type: "create"; id: string; item?: Backlog }
  | { type: "done" | "cancel" | "start" | "reopen" | "delete"; task: Task };
type Intent = { navigate: boolean; handled: boolean; epoch: number };

export function BoardScreen(props: PluginScreenProps & { openSettings: () => void }) {
  return <Surface theme={props.theme} layout={props.layout}><BoardContent key={props.host.id} {...props} /></Surface>;
}

function BoardContent({ host, navigation, openSettings }: PluginScreenProps & { openSettings: () => void }) {
  const read = useRpc(boardRpc), act = useRpc(actionRpc), newDraft = useRpc(draftIdRpc);
  const dismiss = useRpc(dismissOperationRpc), stop = useRpc(stopOperationRpc);
  const cache = useQueryClient();
  const key = ["zootree", "board", host.id];
  const query = useQuery({ queryKey: key, queryFn: () => read({}),
    refetchInterval: (current) => current.state.data?.operations.some((entry) => !entry.result) ? 700 : 3000 });
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [deleteRequest, setDeleteRequest] = useState<Extract<Action, { kind: "delete-backlog" }> | null>(null);
  const [operationView, setOperationView] = useState<string | null>(null);
  const [recordsOpen, setRecordsOpen] = useState(false);
  const [busy, setBusy] = useState(false), [restore, setRestore] = useState(0);
  const [error, setError] = useState<string | null>(null), [notice, setNotice] = useState<string | null>(null);
  const pending = useRef(false), intents = useRef(new Map<string, Intent>()), viewEpoch = useRef(0);
  const currentView = useRef(operationView); currentView.current = operationView;
  const board = query.data;
  const job = board?.operations.find((entry) => entry.id === operationView);
  const confirmation: Confirmation | null = job && isOperationConfirmation(job.result)
    ? { id: job.id, request: job.input, result: job.result } : null;

  const operate = async (fn: () => Promise<void>) => {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError(null);
    try { await fn(); } catch (error) { setError(error instanceof Error ? error.message : String(error)); }
    finally { pending.current = false; setBusy(false); }
  };
  const close = () => {
    viewEpoch.current++;
    if (operationView) { const intent = intents.current.get(operationView); if (intent) intent.navigate = false; }
    setDialog(null); setDeleteRequest(null); setOperationView(null); setRestore((n) => n + 1);
  };
  const acknowledge = (id: string) => void operate(async () => { await dismiss({ id }); await query.refetch(); });
  const requestClose = () => {
    if (confirmation) acknowledge(confirmation.id);
    Keyboard.dismiss(); close();
  };
  const dismissCurrent = useRef(() => {});
  dismissCurrent.current = requestClose;
  useEffect(() => {
    if (!dialog && !operationView) return;
    const dismissTop = () => { dismissCurrent.current(); return true; };
    const key = (event: KeyInput) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); dismissTop(); }
    };
    const document = webDocument();
    document?.addEventListener("keydown", key, true);
    const back = BackHandler.addEventListener("hardwareBackPress", dismissTop);
    return () => { document?.removeEventListener("keydown", key, true); back.remove(); };
  }, [dialog, operationView]);
  const openDialog = (next: Dialog) => {
    viewEpoch.current++;
    setRecordsOpen(false);
    setError(null); setNotice(null); setDeleteRequest(null); setOperationView(null); setDialog(next);
  };
  const createDraft = (item?: Backlog) => void operate(async () => {
    const epoch = viewEpoch.current;
    const id = item?.id ?? (await newDraft({})).id;
    if (viewEpoch.current === epoch) openDialog({ type: "create", item, id });
  });
  const submit = (request: Action, dismissId?: string) => void operate(async () => {
    const epoch = viewEpoch.current, foreground = !!dialog || !!operationView;
    if (foreground) { Keyboard.dismiss(); setOperationView("submitting"); }
    try {
      if (dismissId) await dismiss({ id: dismissId });
      const { id } = await newDraft({});
      const result = await act({ id, action: request });
      // Response latency must not reopen a form that the user already left.
      const sameView = viewEpoch.current === epoch;
      intents.current.set(result.id, { navigate: sameView && (request.kind === "open" || request.kind === "retry" || foreground), handled: false, epoch });
      if (foreground && sameView) setOperationView(result.id);
      cache.setQueryData<Board>(key, (data) => data ? { ...data, operations: [...data.operations.filter((entry) => entry.id !== result.id && entry.id !== dismissId), result] } : data);
      await query.refetch();
    } catch (error) {
      if (foreground && viewEpoch.current === epoch) setOperationView(null);
      throw error;
    }
  });
  useEffect(() => {
    for (const entry of board?.operations ?? []) {
      const intent = intents.current.get(entry.id), result = entry.result;
      if (!intent || intent.handled || !result) continue;
      intent.handled = true;
      if (result.state === "ok") {
        const shouldNavigate = intent.navigate && intent.epoch === viewEpoch.current;
        if (shouldNavigate) setRecordsOpen(false);
        if (currentView.current === entry.id) close();
        setNotice(result.warnings?.join("\n") || "操作已完成。");
        if (shouldNavigate && navigation) {
          if (result.agentId) navigation.openAgent({ agentId: result.agentId, serverId: host.id });
          else if (result.workspaceId) navigation.openWorkspace({ workspaceId: result.workspaceId, serverId: host.id });
        }
      } else if (result.state === "observed") setNotice(result.message);
    }
  }, [board?.operations]);

  const action = (card: Card, kind: CardAction) => {
    if (card.kind === "backlog") {
      if (kind === "edit") openDialog({ type: "backlog", item: card.draft }); else createDraft(card.draft);
      return;
    }
    if (kind === "open" || kind === "retry") submit({ kind, ...workspaceTarget(card.task) });
    else if (kind === "start" || kind === "done" || kind === "cancel" || kind === "reopen" || kind === "delete") openDialog({ type: kind, task: card.task });
  };
  const requestStop = (id: string) => void operate(async () => {
    await stop({ id }); setNotice("已请求停止，正在等待 Zootree 的最终结果。"); await query.refetch();
  });
  const showResult = (entry: BoardOperation) => { viewEpoch.current++; setError(null); setOperationView(entry.id); setDialog(null); };
  const changeRecords = (open: boolean) => { viewEpoch.current++; setRecordsOpen(open); };
  const returnToForm = () => {
    if (dialog?.type === "create" || dialog?.type === "backlog") {
      void cache.invalidateQueries({ queryKey: ["zootree", "branches", host.id] });
    }
    setOperationView(null);
  };
  const continueCleanup = () => {
    if (!job || (job.input.kind !== "done" && job.input.kind !== "cancel")) return;
    submit({ ...job.input, continueCleanup: job.id });
  };
  const formTitle = dialog?.type === "create" ? "创建 TODO" : dialog?.type === "backlog" ? dialog.item ? "编辑 Backlog" : "新建 Backlog"
    : dialog?.type === "start" ? "启动任务" : dialog?.type === "done" ? "完成任务" : dialog?.type === "cancel" ? "取消任务" : dialog?.type === "delete" ? "删除取消任务？" : "重开任务";
  const formProps = { hostId: host.id, busy, submit: (request: Action) => {
    if (request.kind === "delete-backlog") { Keyboard.dismiss(); setDeleteRequest(request); }
    else submit(request);
  } };
  return <>
    <BoardView host={host} board={board} loading={query.isPending} refreshing={query.isFetching} busy={busy} blocked={!!dialog || !!operationView}
      error={error ?? query.error?.message ?? null} notice={notice} restoreFocus={restore}
      recordsOpen={recordsOpen} onRecordsOpenChange={changeRecords}
      onRefresh={() => void query.refetch()} onSettings={openSettings} onNewBacklog={() => openDialog({ type: "backlog" })}
      onNewTask={() => createDraft()} onAction={action} onResult={showResult} onStop={requestStop} />
    <FormModal title={deleteRequest ? "删除 Backlog？" : operationView ? confirmation ? "确认操作" : "操作进度与结果" : formTitle} open={!!dialog || !!operationView}
      size={confirmation || deleteRequest || (!operationView && dialog?.type === "delete") ? "confirmation" : "form"}
      onRequestClose={() => dismissCurrent.current()} dismissOnBackdrop={!confirmation && !deleteRequest && dialog?.type !== "delete"}>
        {error && <View style={{ padding: 12 }}><Note danger>{error}</Note></View>}
        {dialog && <View style={{ flex: 1, minHeight: 0, display: operationView || deleteRequest ? "none" : "flex" }}>
          {dialog.type === "backlog" && <DraftForm {...formProps} type="backlog" item={dialog.item} id="" repos={board?.repos ?? []} reposError={board?.reposError} />}
          {dialog.type === "create" && <DraftForm {...formProps} type="create" item={dialog.item} id={dialog.id} repos={board?.repos ?? []} reposError={board?.reposError} />}
          {dialog.type === "start" && <StartForm {...formProps} task={dialog.task} />}
          {dialog.type === "done" && <DoneForm {...formProps} task={dialog.task} />}
          {dialog.type === "cancel" && <CancelForm {...formProps} task={dialog.task} />}
          {dialog.type === "reopen" && <ReopenForm {...formProps} task={dialog.task} />}
          {dialog.type === "delete" && <DeleteTaskConfirmation task={dialog.task} busy={busy}
            onExit={requestClose} onConfirm={() => submit({ kind: "delete", ...workspaceTarget(dialog.task) })} />}
        </View>}
        {deleteRequest && <DeleteBacklogConfirmation title={dialog?.type === "backlog" ? dialog.item?.title ?? "" : ""} busy={busy}
          onExit={() => setDeleteRequest(null)} onConfirm={() => { setDeleteRequest(null); submit(deleteRequest); }} />}
        {operationView && (confirmation ? <ConfirmationView value={confirmation} busy={busy}
          onExit={requestClose} onConfirm={() => { const next = confirmedRequest(confirmation); if (next) submit(next, confirmation.id); }} />
          : <OperationView job={job} busy={busy} returnToRecords={recordsOpen} onClose={close} onStop={() => requestStop(operationView)}
            onContinueCleanup={job?.result?.state === "error" && job.result.cleanup === job.input.kind
              && board?.workspaces.some((task) => "name" in job.input && task.name === job.input.name
                && task.created_at === job.input.createdAt && task.status === "in_progress"
                && (job.result?.state !== "error" || (job.result.cleanupId
                  ? job.result.cleanupId === task.cleanup_pending_id : task.cleanup_pending === job.result.cleanup))) ? continueCleanup : undefined}
            onBack={dialog && job?.result?.state === "error" ? returnToForm : undefined} />)}
    </FormModal>
  </>;
}

function OperationView({ job, busy, returnToRecords, onClose, onStop, onBack, onContinueCleanup }: {
  job?: BoardOperation; busy: boolean; returnToRecords: boolean; onClose: () => void; onStop: () => void; onBack?: () => void; onContinueCleanup?: () => void;
}) {
  const result = job?.result;
  return <FormFrame footer={<>
    {onContinueCleanup && <Button label="继续清理" primary disabled={busy} onPress={onContinueCleanup} />}
    {onBack && <Button label="返回表单" onPress={onBack} />}
    {!result && job?.operationId && <Button label="请求停止" icon="Square" danger disabled={busy} onPress={onStop} />}
    <Button label={returnToRecords ? "返回操作记录" : result ? "返回任务列表" : "先返回任务列表"} primary onPress={onClose} />
  </>}>
    <Label bold variant="lg">{!result ? "操作进行中" : result.state === "error" ? "操作未完成" : "操作结果"}</Label>
    {job && "name" in job.input && <Label mono muted>{job.input.name}</Label>}
    {!result ? <Note>{job?.operationId ? "正在跟踪 Zootree 操作。你可以先返回，操作会继续执行。" : "正在提交操作。你可以先返回，稍后查看结果。"}</Note>
      : result.state === "error" || result.state === "observed" ? <Note danger={result.state === "error"}>{result.message}</Note>
        : <Note icon="CircleCheck">{result.state === "ok" ? result.warnings?.join("\n") || "操作已完成。" : "请返回任务列表核对最新状态。"}</Note>}
    {job?.operationId && <Label mono muted selectable variant="small">{job.operationId}</Label>}
  </FormFrame>;
}

function ConfirmationView({ value, busy, onExit, onConfirm }: { value: Confirmation; busy: boolean; onExit: () => void; onConfirm: () => void }) {
  const c = useColors(), { result } = value;
  const title = result.state === "switches" ? "确认切换分支" : result.state === "preview" ? "确认覆盖 worktree"
    : result.state === "cleanup-processes" ? "工作区仍有进程运行" : "确认丢弃未提交改动";
  return <FormFrame fitContent footer={<>
    <Button label="退出操作" disabled={busy} onPress={onExit} />
    <Button label={result.state === "switches" ? "确认切换并继续" : result.state === "preview" ? "确认覆盖并重开" : result.state === "cleanup-processes" ? "继续操作" : value.request.kind === "delete" ? "确认丢弃并删除" : "确认丢弃并取消"}
      primary={result.state === "switches" || result.state === "cleanup-processes"} danger={result.state === "uncommitted" || result.state === "preview"} disabled={busy} onPress={onConfirm} />
  </>}>
    <Label bold variant="lg">{title}</Label>
    {result.state === "switches" ? <>
      <Note>以下注册仓库需要切换到目标分支，再合入任务分支。</Note>
      {result.switches.map((item) => <View key={item.repo} style={{ gap: 6, padding: 12, borderWidth: .5, borderColor: c.border, borderRadius: 8 }}>
        <Label bold>{item.repo}</Label><Label mono selectable>当前分支 {item.current} → 目标分支 {item.target}</Label>
        <Label muted mono selectable variant="small">待合入 {item.workspace_branch}</Label>
      </View>)}
    </> : result.state === "preview" ? <>
      <Note danger>覆盖会删除所列路径内的未提交和未跟踪文件。</Note>
      {result.lines.map((line, index) => <Label key={index} selectable mono variant="read">{line}</Label>)}
    </> : result.state === "cleanup-processes" ? <>
      <Note>这些进程正在使用工作区。你可以先停止它们，也可以继续。</Note>
      {result.processes.map((process) => <Label key={process.pid} mono selectable>{process.command} (PID {process.pid})</Label>)}
    </> : <><Note danger>继续会删除以下仓库中已确认的未提交改动。</Note>
      {result.changes.map((change) => <Label key={change.repo} selectable mono>{change.repo}</Label>)}
    </>}
  </FormFrame>;
}

function DeleteBacklogConfirmation({ title, busy, onExit, onConfirm }: {
  title: string; busy: boolean; onExit: () => void; onConfirm: () => void;
}) {
  const first = useInitialFocus();
  return <FormFrame fitContent footer={<>
    <Button elementRef={first} label="取消删除" disabled={busy} onPress={onExit} />
    <Button label="确认删除 Backlog" danger disabled={busy} onPress={onConfirm} />
  </>}>
    <Label bold>{title}</Label>
    <Note danger>删除后，这条已保存的 Backlog 无法恢复。</Note>
  </FormFrame>;
}

function DeleteTaskConfirmation({ task, busy, onExit, onConfirm }: {
  task: Task; busy: boolean; onExit: () => void; onConfirm: () => void;
}) {
  const first = useInitialFocus();
  return <FormFrame fitContent footer={<>
    <Button elementRef={first} label="取消删除" disabled={busy} onPress={onExit} />
    <Button label="确认删除任务" icon="Trash2" danger disabled={busy} onPress={onConfirm} />
  </>}>
    <Label bold>{task.title}</Label>
    <Note danger>删除后无法恢复或重开此任务。残留的 worktree 将被清理，并按现有规则移除对应 Paseo 关联；未提交改动需要另行确认。</Note>
    <Label muted>源仓库、任务分支和持久化会话历史将保留。</Label>
  </FormFrame>;
}
