import { errorMessage, MessageError, msg, type Message } from "../shared/messages.ts";
import { useLocale } from "./i18n.ts";
import { useRpc, type PluginScreenProps } from "@getpaseo/plugin/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { BackHandler, Keyboard, View } from "react-native";
import { actionRpc, boardQueryRpc, readLogsRpc, dismissOperationRpc, stopOperationRpc, draftIdRpc, type Action, type BoardQuery, type BoardFilter, type BoardOperation } from "../shared/rpc.ts";
import { CancelForm, DoneForm, DraftForm, ReopenForm, StartForm, workspaceTarget } from "./forms.tsx";
import { boardSession, confirmedRequest, isOperationConfirmation, type Backlog, type Card, type Confirmation, type Task } from "./layout-model.ts";
import { BoardView, type CardAction } from "./board-view.tsx";
import { Button, FormFrame, FormModal, Label, Note, Surface, useColors, useInitialFocus } from "./ui.tsx";
import { boardClientId, emptyFilter, initialLimits, querySession } from "./board-query-state.ts";
import { LogHost, useBoardLogReporter } from "./board-logs.ts";
import { webDocument, type KeyInput } from "./web.ts";

export type Dialog =
  | { type: "backlog"; item?: Backlog }
  | { type: "create"; id: string; item?: Backlog }
  | { type: "done" | "cancel" | "start" | "reopen" | "delete"; task: Task };
type Intent = { navigate: boolean; handled: boolean; epoch: number };

export function BoardScreen(props: PluginScreenProps & { openSettings: () => void }) {
  return <Surface theme={props.theme} layout={props.layout}><LogHost.Provider value={props.host.id}><BoardContent key={props.host.id} {...props} /></LogHost.Provider></Surface>;
}

function BoardContent({ host, navigation, openSettings }: PluginScreenProps & { openSettings: () => void }) {
  const { t, render } = useLocale();
  const read = useRpc(boardQueryRpc), markRead = useRpc(readLogsRpc), act = useRpc(actionRpc), newDraft = useRpc(draftIdRpc);
  const dismiss = useRpc(dismissOperationRpc), stop = useRpc(stopOperationRpc);
  const cache = useQueryClient();
  const session = querySession(host.id), clientId = boardClientId();
  const [filter, setFilter] = useState(session.filter), [limits, setLimits] = useState(session.limits);
  const [applied, setApplied] = useState(session.filter), [filterEpoch, setFilterEpoch] = useState(0);
  const logs = useBoardLogReporter(host.id);
  const key = ["zootree", "board-query", host.id, clientId, applied, limits];
  const query = useQuery({ queryKey: key, queryFn: () => read({ clientId, filter: applied, limits }),
    placeholderData: (previous) => previous,
    refetchInterval: (current) => current.state.data?.operations.some((entry) => !entry.result) ? 700 : 3000 });
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [deleteRequest, setDeleteRequest] = useState<Extract<Action, { kind: "delete-backlog" }> | null>(null);
  const [operationView, setOperationView] = useState<string | null>(null);
  const [recordsOpen, setRecordsOpen] = useState(false);
  const [busy, setBusy] = useState(false), [restore, setRestore] = useState(0);
  const [error, setError] = useState<Message | null>(null);
  const pending = useRef(false), intents = useRef(new Map<string, Intent>()), viewEpoch = useRef(0);
  const currentView = useRef(operationView); currentView.current = operationView;
  const displayKey = JSON.stringify({ filter: applied, limits });
  const received = query.data;
  if (received?.querySupported === true && !received.diagnostics.error && !query.isPlaceholderData) session.lastDisplay = { key: displayKey, board: received };
  const previous = session.lastDisplay?.key === displayKey ? session.lastDisplay.board : undefined;
  // A failed read cannot erase the last matching page or its reading position.
  const board = received && !query.isPlaceholderData && received.querySupported !== false && received.diagnostics.error && previous
    ? { ...received, backlog: previous.backlog, workspaces: previous.workspaces, pages: previous.pages, filterRepos: previous.filterRepos }
    : received;
  const filterChange = (next: BoardFilter) => { session.filter = next; session.limits = initialLimits(); setFilter(next); };
  useEffect(() => {
    if (filter === applied) return;
    const timer = setTimeout(() => { session.filter = filter; session.limits = initialLimits(); setLimits(session.limits); setApplied(filter); boardSession(host.id).scroll = {}; setFilterEpoch((value) => value + 1); }, 200);
    return () => clearTimeout(timer);
  }, [filter]);
  useEffect(() => {
    if (board?.querySupported === false && (filter.keyword || filter.repos.length || filter.unassigned)) filterChange(emptyFilter());
  }, [board?.querySupported]);
  useEffect(() => {
    if (query.error) void logs.publish({ source: "client-query", key: "board", severity: "error", title: msg("board.readFailed"), message: query.error.message, active: true });
    else if (query.isSuccess && !query.isFetching && !query.isPlaceholderData) void logs.publish({ source: "client-query", key: "board", severity: "error", title: msg("board.readFailed"), message: "", active: false });
  }, [query.error, query.isSuccess, query.isFetching, query.isPlaceholderData]);
  useEffect(() => { if (recordsOpen && !dialog && !operationView) logs.acknowledge(); }, [recordsOpen, dialog, operationView, logs.logs.length]);
  useEffect(() => { if (query.isSuccess) void logs.retry(); }, [query.dataUpdatedAt]);
  const readThrough = useRef(-1);
  useEffect(() => {
    if (!recordsOpen || dialog || operationView || !board || readThrough.current >= board.logSequence) return;
    const sequence = board.logSequence; readThrough.current = sequence; logs.acknowledge();
    cache.setQueryData<BoardQuery>(key, (value) => value ? { ...value, unreadExceptions: 0 } : value);
    void markRead({ clientId, throughSequence: sequence }).then(() => cache.invalidateQueries({ queryKey: ["zootree", "board-query", host.id] }))
      .catch((value: unknown) => { readThrough.current = -1; void logs.publish({ source: "client-log", key: "read", severity: "error", title: msg("log.markReadFailed"), message: value instanceof Error ? value.message : String(value) }); });
  }, [recordsOpen, dialog, operationView, board?.logSequence]);
  const job = board?.operations.find((entry) => entry.id === operationView);
  const confirmation: Confirmation | null = job && isOperationConfirmation(job.result)
    ? { id: job.id, request: job.input, result: job.result } : null;

  const operate = async (fn: () => Promise<void>) => {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError(null);
    try { await fn(); } catch (error) { const message = errorMessage(error); setError(message); void logs.publish({ source: "client-action", key: `${Date.now()}`, severity: "error", title: msg("operation.requestFailed"), message }); }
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
    setError(null); setDeleteRequest(null); setOperationView(null); setDialog(next);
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
      cache.setQueryData<BoardQuery>(key, (data) => data ? { ...data, operations: [...data.operations.filter((entry) => entry.id !== result.id && entry.id !== dismissId), result] } : data);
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
        if (shouldNavigate && navigation) {
          if (result.agentId) navigation.openAgent({ agentId: result.agentId, serverId: host.id });
          else if (result.workspaceId) navigation.openWorkspace({ workspaceId: result.workspaceId, serverId: host.id });
        }
      }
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
    const { error } = await stop({ id });
    if (error) throw new MessageError(error);
    await logs.publish({ source: "client-stop", key: id, severity: "info", title: msg("operation.stopRequested"), message: msg("operation.stopWaiting") });
    await query.refetch();
  });
  const showResult = (entry: BoardOperation) => { viewEpoch.current++; setError(null); setOperationView(entry.id); setDialog(null); };
  const changeRecords = (open: boolean) => { viewEpoch.current++; if (open) logs.acknowledge(); setRecordsOpen(open); };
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
  const formTitle = dialog?.type === "create" ? t("action.create") : dialog?.type === "backlog" ? dialog.item ? t("action.editBacklog") : t("board.newBacklog")
    : dialog?.type === "start" ? t("action.startTask") : dialog?.type === "done" ? t("action.finishTask") : dialog?.type === "cancel" ? t("action.cancelTask") : dialog?.type === "delete" ? t("action.deleteCanceledQuestion") : t("action.reopenTask");
  const formProps = { hostId: host.id, busy, submit: (request: Action) => {
    if (request.kind === "delete-backlog") { Keyboard.dismiss(); setDeleteRequest(request); }
    else submit(request);
  } };
  return <>
    <BoardView host={host} board={board} loading={query.isPending} refreshing={query.isFetching} busy={busy} blocked={!!dialog || !!operationView}
      restoreFocus={restore} filter={filter} onFilterChange={filterChange} filterEpoch={filterEpoch}
      onLoadMore={(lane) => { session.limits = { ...limits, [lane]: limits[lane] + 30 }; setLimits(session.limits); }}
      logs={[...logs.logs, ...(board?.logs ?? [])]} unreadExceptions={(board?.unreadExceptions ?? 0) + logs.unread}
      recordsOpen={recordsOpen} onRecordsOpenChange={changeRecords}
      onRefresh={() => void query.refetch()} onSettings={openSettings} onNewBacklog={() => openDialog({ type: "backlog" })}
      onNewTask={() => createDraft()} onAction={action} onResult={showResult} onStop={requestStop} />
    <FormModal title={deleteRequest ? t("action.deleteBacklogQuestion") : operationView ? confirmation ? t("operation.confirm") : t("operation.progressAndResult") : formTitle} open={!!dialog || !!operationView}
      size={confirmation || deleteRequest || (!operationView && dialog?.type === "delete") ? "confirmation" : "form"}
      onRequestClose={() => dismissCurrent.current()} dismissOnBackdrop={!confirmation && !deleteRequest && dialog?.type !== "delete"}>
        {error && <View style={{ padding: 12 }}><Note danger>{render(error)}</Note></View>}
        {dialog && <View style={{ flex: 1, minHeight: 0, display: operationView || deleteRequest ? "none" : "flex" }}>
          {dialog.type === "backlog" && <DraftForm {...formProps} type="backlog" item={dialog.item} id="" repos={board?.repos ?? []} reposError={render(board?.reposError)} />}
          {dialog.type === "create" && <DraftForm {...formProps} type="create" item={dialog.item} id={dialog.id} repos={board?.repos ?? []} reposError={render(board?.reposError)} />}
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
            onContinueCleanup={job?.canContinueCleanup ? continueCleanup : undefined}
            onBack={dialog && job?.result?.state === "error" ? returnToForm : undefined} />)}
    </FormModal>
  </>;
}

function OperationView({ job, busy, returnToRecords, onClose, onStop, onBack, onContinueCleanup }: {
  job?: BoardOperation; busy: boolean; returnToRecords: boolean; onClose: () => void; onStop: () => void; onBack?: () => void; onContinueCleanup?: () => void;
}) {
  const { t, render } = useLocale();
  const result = job?.result;
  return <FormFrame footer={<>
    {onContinueCleanup && <Button label={t("operation.continueCleanup")} primary disabled={busy} onPress={onContinueCleanup} />}
    {onBack && <Button label={t("operation.backToForm")} onPress={onBack} />}
    {!result && job?.operationId && <Button label={t("operation.requestStop")} icon="Square" danger disabled={busy} onPress={onStop} />}
    <Button label={returnToRecords ? t("operation.backToLog") : result ? t("operation.backToBoard") : t("operation.returnToBoard")} primary onPress={onClose} />
  </>}>
    <Label bold variant="lg">{!result ? t("operation.inProgress") : result.state === "error" ? t("operation.incomplete") : t("operation.result")}</Label>
    {job && "name" in job.input && <Label mono muted>{job.input.name}</Label>}
    {!result ? <Note>{job?.operationId ? t("operation.tracking") : t("operation.submitting")}</Note>
      : result.state === "error" || result.state === "observed" ? <Note danger={result.state === "error"}>{render(result.message)}</Note>
        : <Note icon="CircleCheck">{result.state === "ok" ? result.warnings?.map(render).join("\n") || t("operation.completed") : t("operation.reviewBoard")}</Note>}
    {job?.operationId && <Label mono muted selectable variant="small">{job.operationId}</Label>}
  </FormFrame>;
}

function ConfirmationView({ value, busy, onExit, onConfirm }: { value: Confirmation; busy: boolean; onExit: () => void; onConfirm: () => void }) {
  const { t } = useLocale();
  const c = useColors(), { result } = value;
  const title = result.state === "switches" ? t("confirm.switchBranches") : result.state === "preview" ? t("confirm.overwriteWorktrees")
    : result.state === "cleanup-processes" ? t("confirm.runningProcesses") : t("confirm.discardChanges");
  return <FormFrame fitContent footer={<>
    <Button label={t("confirm.exit")} disabled={busy} onPress={onExit} />
    <Button label={result.state === "switches" ? t("confirm.switchAndContinue") : result.state === "preview" ? t("confirm.overwriteAndReopen") : result.state === "cleanup-processes" ? t("confirm.continue") : value.request.kind === "delete" ? t("confirm.discardAndDelete") : t("confirm.discardAndCancel")}
      primary={result.state === "switches" || result.state === "cleanup-processes"} danger={result.state === "uncommitted" || result.state === "preview"} disabled={busy} onPress={onConfirm} />
  </>}>
    <Label bold variant="lg">{title}</Label>
    {result.state === "switches" ? <>
      <Note>{t("confirm.switchHint")}</Note>
      {result.switches.map((item) => <View key={item.repo} style={{ gap: 6, padding: 12, borderWidth: .5, borderColor: c.border, borderRadius: 8 }}>
        <Label bold>{item.repo}</Label><Label mono selectable>{t("confirm.branchChange", { current: item.current, target: item.target })}</Label>
        <Label muted mono selectable variant="small">{t("confirm.incoming", { branch: item.workspace_branch })}</Label>
      </View>)}
    </> : result.state === "preview" ? <>
      <Note danger>{t("confirm.overwriteHint")}</Note>
      {result.lines.map((line, index) => <Label key={index} selectable mono variant="read">{line}</Label>)}
    </> : result.state === "cleanup-processes" ? <>
      <Note>{t("confirm.processHint")}</Note>
      {result.processes.map((process) => <Label key={process.pid} mono selectable>{process.command} (PID {process.pid})</Label>)}
    </> : <><Note danger>{t("confirm.discardHint")}</Note>
      {result.changes.map((change) => <Label key={change.repo} selectable mono>{change.repo}</Label>)}
    </>}
  </FormFrame>;
}

function DeleteBacklogConfirmation({ title, busy, onExit, onConfirm }: {
  title: string; busy: boolean; onExit: () => void; onConfirm: () => void;
}) {
  const { t } = useLocale();
  const first = useInitialFocus();
  return <FormFrame fitContent footer={<>
    <Button elementRef={first} label={t("confirm.keepTask")} disabled={busy} onPress={onExit} />
    <Button label={t("confirm.deleteBacklog")} danger disabled={busy} onPress={onConfirm} />
  </>}>
    <Label bold>{title}</Label>
    <Note danger>{t("confirm.deleteBacklogHint")}</Note>
  </FormFrame>;
}

function DeleteTaskConfirmation({ task, busy, onExit, onConfirm }: {
  task: Task; busy: boolean; onExit: () => void; onConfirm: () => void;
}) {
  const { t } = useLocale();
  const first = useInitialFocus();
  return <FormFrame fitContent footer={<>
    <Button elementRef={first} label={t("confirm.keepTask")} disabled={busy} onPress={onExit} />
    <Button label={t("confirm.deleteTask")} icon="Trash2" danger disabled={busy} onPress={onConfirm} />
  </>}>
    <Label bold>{task.title}</Label>
    <Note danger>{t("confirm.deleteTaskHint")}</Note>
    <Label muted>{t("confirm.deleteTaskRetained")}</Label>
  </FormFrame>;
}
