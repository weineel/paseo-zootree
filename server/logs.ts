import { randomUUID } from "node:crypto";
import { logReport, readLogsRpc, type Action, type BoardLog, type BoardOperation, type LogReport } from "../shared/rpc.ts";
import type { BoardState, State } from "./state.ts";

const actionLabels: Record<Action["kind"], string> = {
  "save-backlog": "保存 Backlog", "delete-backlog": "删除 Backlog", create: "创建 TODO", review: "更新审核状态",
  start: "启动任务", open: "打开工作区", retry: "重试操作", done: "完成任务", cancel: "取消任务", delete: "删除任务", reopen: "重开任务",
};

export function needsOperationConfirmation(operation: BoardOperation): boolean {
  return !!operation.result && ["switches", "uncommitted", "preview", "cleanup-processes"].includes(operation.result.state);
}

function retainLogs(state: BoardState): void {
  const protectedOperations = new Set(state.operations.filter((job) => !job.result || needsOperationConfirmation(job)).map((job) => job.id));
  const activeDiagnostics = new Set(Object.values(state.activeLogs));
  const removable = state.logs.filter((log) => (!log.operationRecordId || !protectedOperations.has(log.operationRecordId)) && !activeDiagnostics.has(log.id))
    .sort((a, b) => a.sequence - b.sequence);
  const expired = new Set(removable.slice(0, Math.max(0, state.logs.length - 200)).map((log) => log.id));
  state.logs = state.logs.filter((log) => !expired.has(log.id));
  for (const [key, id] of Object.entries(state.logKeys)) if (expired.has(id)) delete state.logKeys[key];
  for (const entries of Object.values(state.logReadEntries)) for (const id of Object.keys(entries)) if (expired.has(id)) delete entries[id];
}

export function syncOperationLogs(state: BoardState): void {
  for (const operation of state.operations) {
    const { input, result } = operation;
    const subject = "title" in input ? input.title : "name" in input ? input.name : "";
    const title = `${actionLabels[input.kind]}${subject ? ` · ${subject}` : ""}`;
    const severity: BoardLog["severity"] = !result ? "info" : result.state === "error" ? "error"
      : needsOperationConfirmation(operation) || (result.state === "ok" && result.warnings?.length) ? "warning"
      : result.state === "ok" ? "success" : "info";
    const message = !result ? "正在执行…" : result.state === "ok" ? result.warnings?.join("\n") || "操作已完成。"
      : result.state === "error" || result.state === "observed" ? result.message
      : result.state === "switches" ? "需要确认目标分支切换。"
      : result.state === "uncommitted" ? "需要确认未提交改动。"
      : result.state === "cleanup-processes" ? "需要确认工作区运行进程。"
      : result.state === "preview" ? result.lines.join("\n") : result.message || "操作仍在运行。";
    const previous = state.logs.find((log) => log.operationRecordId === operation.id);
    if (!previous && operation.logId) continue;
    if (previous?.severity === severity && previous.title === title && previous.message === message) continue;
    const entry = { source: "operation", title, message, severity };
    if (previous) Object.assign(previous, entry, { sequence: ++state.logSequence });
    else {
      operation.logId = randomUUID();
      state.logs.push({ ...entry, id: operation.logId, operationRecordId: operation.id, sequence: ++state.logSequence, createdAt: new Date().toISOString() });
    }
  }
  retainLogs(state);
}

export class BoardLogs {
  constructor(private readonly state: State) {}

  report(input: LogReport): void {
    const report = logReport.parse(input);
    this.state.update((state) => {
      const key = JSON.stringify([report.source, report.key]);
      if (report.active === false) { delete state.activeLogs[key]; delete state.logKeys[key]; retainLogs(state); return; }
      const previousId = report.active === true ? state.activeLogs[key] : state.logKeys[key];
      let entry = state.logs.find((log) => log.id === previousId);
      const fields = { source: report.source, severity: report.severity, title: report.title, message: report.message };
      if (!entry) {
        entry = { ...fields, id: randomUUID(), sequence: ++state.logSequence, createdAt: new Date().toISOString() };
        state.logs.push(entry);
        state.logKeys[key] = entry.id;
        if (report.active === true) state.activeLogs[key] = entry.id;
      } else if (entry.severity !== report.severity || entry.title !== report.title || entry.message !== report.message) {
        Object.assign(entry, fields, { sequence: ++state.logSequence });
      }
      if (report.readByClientId && entry.sequence > (state.logReadThrough[report.readByClientId] ?? 0)) {
        const viewed = state.logReadEntries[report.readByClientId] ??= {};
        viewed[entry.id] = Math.max(viewed[entry.id] ?? 0, entry.sequence);
      }
      retainLogs(state);
    });
  }

  read(clientId: string, throughSequence: number): void {
    ({ clientId, throughSequence } = readLogsRpc.input.parse({ clientId, throughSequence }));
    this.state.update((state) => {
      state.logReadThrough[clientId] = Math.max(state.logReadThrough[clientId] ?? 0, Math.min(throughSequence, state.logSequence));
      const entries = state.logReadEntries[clientId];
      if (entries) for (const [id, sequence] of Object.entries(entries)) if (sequence <= state.logReadThrough[clientId]) delete entries[id];
    });
  }

  view(clientId: string): { logs: BoardLog[]; logSequence: number; unreadExceptions: number } {
    this.state.update(syncOperationLogs);
    const state = this.state.read(), through = state.logReadThrough[clientId] ?? 0;
    return {
      logs: [...state.logs].sort((a, b) => b.sequence - a.sequence), logSequence: state.logSequence,
      unreadExceptions: state.logs.filter((log) => log.sequence > through && log.sequence > (state.logReadEntries[clientId]?.[log.id] ?? 0)
        && (log.severity === "warning" || log.severity === "error")).length,
    };
  }
}
