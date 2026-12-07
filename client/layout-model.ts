import { isArchived, type Action, type Board, type Outcome } from "../shared/rpc.ts";
import { tokens } from "./design-system.ts";

export const lanes = [
  { id: "backlog", title: "Backlog", icon: "Inbox" },
  { id: "pending", title: "TODO", icon: "CircleDashed" },
  { id: "in_progress", title: "In Progress", icon: "CircleDot" },
  { id: "done", title: "Done", icon: "CircleCheck" },
  { id: "canceled", title: "Cancel", icon: "CircleSlash" },
] as const;
export type LaneId = typeof lanes[number]["id"];
export type Task = Board["workspaces"][number];
export type Backlog = Board["backlog"][number];
export type Card = { kind: "task"; key: string; task: Task } | { kind: "backlog"; key: string; draft: Backlog };
export type Lane = typeof lanes[number] & { cards: Card[] };
export type DetailMode = "inline" | "floating" | "sheet";
export type Confirmation = { request: Action; result: Extract<Outcome, { state: "switches" | "uncommitted" | "preview" | "cleanup-processes" }>; id: string };

export function isOperationConfirmation(result: Outcome | undefined): result is Confirmation["result"] {
  return result?.state === "switches" || result?.state === "uncommitted"
    || result?.state === "preview" || result?.state === "cleanup-processes";
}

function newestFirst(a: { created_at?: string }, b: { created_at?: string }): number {
  const time = (value?: string) => {
    const parsed = Date.parse(value ?? "");
    return Number.isFinite(parsed) ? parsed : -Infinity;
  };
  return time(b.created_at) - time(a.created_at) || 0;
}

export function boardLanes(board: Board): Lane[] {
  return lanes.map((lane) => ({ ...lane, cards: lane.id === "backlog"
    ? [...board.backlog].sort(newestFirst).map((draft) => ({ kind: "backlog" as const, key: `backlog:${draft.id}`, draft }))
    : board.workspaces.filter((task) => task.status === lane.id).sort(newestFirst)
      .map((task) => ({ kind: "task" as const, key: `${task.created_at}:${task.name}`, task })),
  }));
}

export function initialLane(board: Lane[]): LaneId {
  return (["in_progress", "pending", "backlog", "done", "canceled"] as const)
    .find((id) => board.some((lane) => lane.id === id && lane.cards.length > 0)) ?? "pending";
}

export function detailMode(width: number, current: DetailMode | null): DetailMode {
  const d = tokens.detail;
  if (width >= d.inline) return "inline";
  if (width >= d.floatBelow) return current === null || current === "inline" ? "inline" : "floating";
  if (width >= d.floating) return "floating";
  if (width >= d.sheetBelow) return current === "sheet" ? "sheet" : "floating";
  return "sheet";
}

export function detailWidth(width: number, preferred: number, mode: DetailMode): number {
  const d = tokens.detail;
  const max = mode === "inline" ? width - d.lanesMin - d.gap : width - d.gap * 2;
  return Math.max(d.min, Math.min(d.max, preferred, max));
}

export function laneWidth(width: number, scale = 1): number {
  return Math.max(tokens.lane.min * scale, Math.min(tokens.lane.max * scale, (width - tokens.lane.gap * 4) / 5));
}

export function canOpen(task: Task): boolean {
  return (task.status === "in_progress" || !!task.workspaceId) && task.followUp !== "archive";
}

const retryLabels = { launch: "action.retryLaunch", reopen: "action.retryOpen", archive: "action.retryCleanup" } as const;
export function primaryAction(card: Card) {
  if (card.kind === "backlog") return { kind: "create", labelKey: "action.toTodo", icon: "ArrowRight" } as const;
  const task = card.task;
  if (task.followUp) return { kind: "retry", labelKey: retryLabels[task.followUp], icon: "RotateCw" } as const;
  if (task.status === "pending") return { kind: "start", labelKey: "action.start", icon: "Play" } as const;
  if (isArchived(task)) return { kind: "reopen", labelKey: "action.reopen", icon: "RotateCcw" } as const;
  return { kind: "open", labelKey: "action.open", icon: "ArrowUpRight" } as const;
}

export function cardDeleteAction(card: Card) {
  if (card.kind === "backlog" || isArchived(card.task)) {
    return { kind: "delete", labelKey: "action.deleteItem", icon: "Trash2", danger: true } as const;
  }
  return null;
}

/** Arrow navigation skips empty lanes; it never invokes a lifecycle action. */
export function moveFocus(board: Lane[], key: string | null, input: string): string | null {
  let column = board.findIndex((lane) => lane.cards.some((card) => card.key === key));
  if (column < 0) return board.find((lane) => lane.cards.length)?.cards[0].key ?? null;
  let row = board[column].cards.findIndex((card) => card.key === key);
  if (["ArrowUp", "k"].includes(input)) row = Math.max(0, row - 1);
  if (["ArrowDown", "j"].includes(input)) row = Math.min(board[column].cards.length - 1, row + 1);
  const direction = ["ArrowLeft", "h"].includes(input) ? -1 : ["ArrowRight", "l"].includes(input) ? 1 : 0;
  if (direction) {
    for (let i = column + direction; i >= 0 && i < board.length; i += direction) {
      if (board[i].cards.length) { column = i; row = Math.min(row, board[i].cards.length - 1); break; }
    }
  }
  return board[column].cards[row]?.key ?? key;
}

export function confirmedRequest(confirmation: Confirmation): Action | null {
  const { request, result } = confirmation;
  if (result.state === "switches" && request.kind === "done") {
    const switches = [...(request.switches ?? [])];
    for (const item of result.switches) {
      const index = switches.findIndex((approved) => approved.repo === item.repo);
      if (index < 0) switches.push(item); else switches[index] = item;
    }
    return { ...request, switches };
  }
  if (result.state === "uncommitted" && (request.kind === "cancel" || request.kind === "delete")) return { ...request, changes: result.changes };
  if (result.state === "cleanup-processes" && (request.kind === "done" || request.kind === "cancel"))
    return { ...request, processes: result.processes };
  if (result.state === "preview" && request.kind === "reopen") return { ...request, preview: false };
  return null;
}

export type BoardSession = {
  lane: LaneId | null; selected: string | null; focus: string | null; detailsOpen: boolean;
  detailWidth: number; horizontal: number; scroll: Record<string, number>; detailsScroll: Record<string, number>;
};
const sessions = new Map<string, BoardSession>();
export function boardSession(hostId: string): BoardSession {
  let value = sessions.get(hostId);
  if (!value) {
    value = { lane: null, selected: null, focus: null, detailsOpen: false, detailWidth: tokens.detail.width, horizontal: 0, scroll: {}, detailsScroll: {} };
    sessions.set(hostId, value);
  }
  return value;
}
