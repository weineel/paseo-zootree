import { useRpc } from "@getpaseo/plugin/client";
import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useEffect, useState } from "react";
import type { Message } from "../shared/messages.ts";
import { boardClientId } from "./board-query-state.ts";
import { reportLogRpc, type BoardLog } from "../shared/rpc.ts";

type Report = { source: string; key: string; severity: BoardLog["severity"]; title: Message; message: Message; active?: boolean; readByClientId?: string };
type Fallback = Record<string, { log: BoardLog; unread: boolean }>;
type PendingReport = { id: string; input: Report; createdAt: string; viewed: boolean };
type Store = { fallback: Fallback; queue: PendingReport[]; latest: Map<string, string>; listeners: Set<() => void>; flushing?: Promise<void> };
export const LogHost = createContext<string | null>(null);
const stores = new Map<string, Store>();
let nextReport = 0;
function hostLogs(hostId: string): Store {
  let store = stores.get(hostId);
  if (!store) { store = { fallback: {}, queue: [], latest: new Map(), listeners: new Set() }; stores.set(hostId, store); }
  return store;
}
function changed(store: Store) { for (const listener of store.listeners) listener(); }
function showPending(store: Store) {
  let next = store.fallback;
  for (const entry of store.queue) {
    const { input, id } = entry;
    if (input.active === false || next[id]) continue;
    next = { ...next, [id]: { log: { id, sequence: 0, createdAt: entry.createdAt,
      severity: input.severity, source: input.source, title: input.title, message: input.message },
      unread: !entry.viewed && (input.severity === "error" || input.severity === "warning") } };
  }
  if (next !== store.fallback) { store.fallback = next; changed(store); }
}
/** Keep diagnosis changes and recovery boundaries ordered, including while offline. */
export function useBoardLogReporter(hostId: string) {
  const report = useRpc(reportLogRpc), cache = useQueryClient(), store = hostLogs(hostId);
  const [fallback, setFallback] = useState(store.fallback);
  useEffect(() => { const listener = () => setFallback(store.fallback); store.listeners.add(listener); listener(); return () => { store.listeners.delete(listener); }; }, [store]);
  const retry = useCallback((): Promise<void> => {
    if (store.flushing) return store.flushing;
    store.flushing = (async () => {
      let saved = false;
      while (store.queue.length) {
        const entry = store.queue[0], { input, id } = entry;
        try {
          const viewed = entry.viewed;
          await report({ ...input, ...(viewed ? { readByClientId: boardClientId() } : {}) });
          // Only this exact entry can become viewed while its upload is in flight.
          if (!viewed && entry.viewed) await report({ ...input, readByClientId: boardClientId() });
          store.queue.shift();
          if (input.active !== false) saved = true;
          if (id in store.fallback) { const next = { ...store.fallback }; delete next[id]; store.fallback = next; changed(store); }
        } catch {
          showPending(store);
          break; // A failed appearance must reach the host before its recovery or recurrence.
        }
      }
      if (saved) void cache.invalidateQueries({ queryKey: ["zootree", "board-query", hostId] });
    })().finally(() => { store.flushing = undefined; });
    return store.flushing;
  }, [report, cache, hostId, store]);
  const publish = useCallback((value: Report) => {
    const input = { ...value, key: `${boardClientId()}:${value.key}` };
    const key = `${input.source}:${input.key}`, fingerprint = JSON.stringify([input.title, input.message, input.severity, input.active ?? null]);
    if (store.latest.get(key) !== fingerprint) {
      store.latest.set(key, fingerprint);
      store.queue.push({ id: `local:${++nextReport}`, input, createdAt: new Date().toISOString(), viewed: false });
      if (Object.keys(store.fallback).length) showPending(store);
    }
    return retry();
  }, [retry, store]);
  const acknowledge = useCallback(() => {
    let next = store.fallback;
    for (const entry of store.queue) {
      if (!next[entry.id] || entry.viewed) continue;
      entry.viewed = true;
      next = { ...next, [entry.id]: { ...next[entry.id], unread: false } };
    }
    if (next !== store.fallback) { store.fallback = next; changed(store); }
  }, [store]);
  return { publish, retry, acknowledge, logs: Object.values(fallback).map((item) => item.log).reverse(), unread: Object.values(fallback).filter((item) => item.unread).length };
}

type RequestStatus = "idle" | "pending" | "error" | "success";
/** Pending reads preserve the previous diagnostic; only completed successful reads recover it. */
export function useLogMessage(hostId: string | null, source: string, key: string, title: Message,
  message: Message | null | undefined, status: RequestStatus, severity: BoardLog["severity"] = "error", persistent = true) {
  const { publish } = useBoardLogReporter(hostId ?? "unscoped");
  const signature = JSON.stringify([title, message]);
  useEffect(() => {
    if (!hostId || status === "pending" || status === "idle") return;
    if (message) void publish({ source, key, severity, title, message, ...(persistent ? { active: true } : {}) });
    else if (persistent && status === "success") void publish({ source, key, severity, title, message: "", active: false });
  }, [publish, hostId, source, key, signature, status, severity, persistent]);
}
