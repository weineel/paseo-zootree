import { randomUUID } from "node:crypto";
import { msg, withDetails, type Message } from "../shared/messages.ts";
import { logReport, readLogsRpc, type Action, type BoardLog, type BoardOperation, type LogReport } from "../shared/rpc.ts";
import type { BoardState, State } from "./state.ts";

const actionLabels: Record<Action["kind"], string> = {
  "save-backlog": "action.saveBacklog", "delete-backlog": "action.deleteBacklog", create: "action.create", review: "action.updateReview",
  start: "action.startTask", open: "action.open", retry: "action.retryOperation", done: "action.finishTask", cancel: "action.cancelTask",
  delete: "action.delete", reopen: "action.reopenTask",
};

const sameMessage = (a: BoardLog["message"], b: BoardLog["message"]) => JSON.stringify(a) === JSON.stringify(b);

// Exact text emitted before structured messages, for comparing active reports during upgrade.
const legacyReportTemplates: Record<string, string> = {
  "connection.installHelp": "请在 Paseo daemon 主机安装 Zootree 0.2.3，并将 zootree 加入 daemon 的 PATH，或设置 PASEO_ZOOTREE_BIN 为可执行文件绝对路径后重启 daemon。https://github.com/weineel/zootree/releases/tag/v0.2.3",
  "connection.pagingUnsupported": "当前 Zootree Daemon 不支持任务过滤与分页。请升级 Zootree 后使用筛选和加载更多；当前保留完整看板浏览。",
  "error.zootreePath": "PASEO_ZOOTREE_BIN 必须是绝对路径。",
  "error.zootreeExecutable": "无法执行指定的 Zootree {{path}}（{{detail}}）。",
  "error.zootreeNotFound": "Paseo daemon 的 PATH 中找不到 zootree。",
  "error.zootreeVersion": "Zootree {{version}} 不兼容，要求 0.2 系列且至少为 {{minimum}}。",
  "error.zootreeConfigPath": "Zootree 未返回绝对配置路径。",
  "error.zootreeDaemonVersion": "Zootree daemon {{daemon}} 与 {{path}}（{{version}}）不兼容。请执行 {{command}} 后重试。",
  "error.zootreeDaemonStart": "无法启动 Zootree daemon（{{path}}）。",
  "error.zootreeResponseLarge": "Zootree 响应超过 16 MiB。",
  "error.zootreeTimeout": "Zootree 请求超时 {{path}}",
  "operation.unexpected": "",
  "repo.added": "已添加仓库 {{repo}}。",
  "repo.removed": "已移除仓库 {{repo}} 的登记。",
  "skill.available": "可以安装官方 zootree-usage。",
  "skill.installed": "官方技能文件已写入。请打开新的 Paseo 会话确认技能发现。",
  "skill.alreadyInstalled": "已有与 v0.2.3 一致的技能文件。请在新会话确认技能发现。",
  "skill.conflict": "同名技能与官方 v0.2.3 不一致。已保留现有文件。",
  "error.skillUnavailable": "无法检查或安装技能。",
};

function legacyReportText(message: Message): string | undefined {
  if (typeof message === "string") return message;
  const template = legacyReportTemplates[message.key];
  if (typeof template !== "string") return undefined;
  const details = (message.details ?? []).map(legacyReportText);
  if (details.includes(undefined)) return undefined;
  const embedded = template.includes("{{detail}}") ? details.shift() : undefined;
  const title = template.replace(/\{\{(\w+)\}\}/g, (token, key: string) =>
    String((key === "detail" ? embedded : message.values?.[key]) ?? token));
  return [title, ...details].filter(Boolean).join(" ");
}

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

export function syncOperationLogs(state: BoardState, updatedOperationId?: string): void {
  for (const operation of state.operations) {
    const { input, result } = operation;
    const subject = "title" in input ? input.title : "name" in input ? input.name : "";
    const title = msg(actionLabels[input.kind], undefined, subject ? [subject] : []);
    const severity: BoardLog["severity"] = !result ? "info" : result.state === "error" ? "error"
      : needsOperationConfirmation(operation) || (result.state === "ok" && result.warnings?.length) ? "warning"
      : result.state === "ok" ? "success" : "info";
    const message = !result ? msg("log.executing") : result.state === "ok" ? withDetails(msg("operation.completed"), result.warnings ?? [])
      : result.state === "error" || result.state === "observed" ? result.message
      : result.state === "switches" ? msg("log.confirmSwitch")
      : result.state === "uncommitted" ? msg("log.confirmDiscard")
      : result.state === "cleanup-processes" ? msg("log.confirmProcesses")
      : result.state === "preview" ? result.lines.join("\n") : result.message || msg("log.operationRunning");
    const previous = state.logs.find((log) => log.operationRecordId === operation.id);
    if (!previous && operation.logId) continue;
    const historicalText = operation.id !== updatedOperationId && typeof previous?.title === "string";
    if (previous?.severity === severity && (historicalText
        || (sameMessage(previous.title, title) && sameMessage(previous.message, message)))) continue;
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
      const fingerprint = JSON.stringify(fields);
      if (entry && typeof entry.title === "string" && typeof report.title !== "string") {
        // Keep the original localized text and its read sequence during a format upgrade.
        if (!entry.upgradedReport && entry.severity === report.severity && typeof entry.message === "string"
            && entry.message === legacyReportText(report.message)) {
          entry.upgradedReport = fingerprint;
        }
        if (entry.upgradedReport !== fingerprint) entry = undefined;
      }
      if (!entry) {
        entry = { ...fields, id: randomUUID(), sequence: ++state.logSequence, createdAt: new Date().toISOString() };
        state.logs.push(entry);
        state.logKeys[key] = entry.id;
        if (report.active === true) state.activeLogs[key] = entry.id;
      } else if (!entry.upgradedReport && (entry.severity !== report.severity || !sameMessage(entry.title, report.title) || !sameMessage(entry.message, report.message))) {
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
      logs: [...state.logs].sort((a, b) => b.sequence - a.sequence).map(({ upgradedReport: _, ...entry }) => entry), logSequence: state.logSequence,
      unreadExceptions: state.logs.filter((log) => log.sequence > through && log.sequence > (state.logReadEntries[clientId]?.[log.id] ?? 0)
        && (log.severity === "warning" || log.severity === "error")).length,
    };
  }
}
