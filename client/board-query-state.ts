import type { BoardFilter, BoardLimits, BoardQuery } from "../shared/rpc.ts";

export const emptyFilter = (): BoardFilter => ({ keyword: "", repos: [], unassigned: false });
export const initialLimits = (): BoardLimits => ({ backlog: 30, pending: 30, in_progress: 30, done: 30, canceled: 30 });
type QuerySession = { filter: BoardFilter; limits: BoardLimits; lastDisplay?: { key: string; board: BoardQuery } };
const sessions = new Map<string, QuerySession>();
export function querySession(hostId: string) {
  let session = sessions.get(hostId);
  if (!session) { session = { filter: emptyFilter(), limits: initialLimits() }; sessions.set(hostId, session); }
  return session;
}
const uuid = () => globalThis.crypto?.randomUUID?.() ?? "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (key) => {
  const value = Math.floor(Math.random() * 16); return (key === "x" ? value : (value & 3) | 8).toString(16);
});
let sessionClientId: string | undefined;
/** Web persists the client identity; native has one identity for this module lifetime. */
export function boardClientId(): string {
  if (sessionClientId) return sessionClientId;
  try {
    const storage = (globalThis as { window?: { localStorage?: { getItem(key: string): string | null; setItem(key: string, value: string): void } } }).window?.localStorage;
    sessionClientId = storage?.getItem("paseo-zootree.client-id") || uuid();
    storage?.setItem("paseo-zootree.client-id", sessionClientId);
  } catch { sessionClientId = uuid(); }
  return sessionClientId;
}
