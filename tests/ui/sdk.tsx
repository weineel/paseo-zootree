import { useCallback } from "react";
import type { RpcDefinition } from "./store.ts";
import { rpc } from "./store.ts";

export function useRpc(definition: RpcDefinition) {
  return useCallback((input: unknown) => rpc(definition.name, input), [definition.name]);
}
export function usePaseo() {
  return { providers: { listAvailable: async () => ({ providers: [{ provider: "codex", available: true }, { provider: "claude", available: true }], error: null }) } };
}
