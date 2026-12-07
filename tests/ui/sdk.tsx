import { useCallback } from "react";
export { defineTranslations, useTranslation } from "../../node_modules/@getpaseo/plugin/dist/client/translations.js";
import type { RpcDefinition } from "./store.ts";
import { launchFixture, rpc } from "./store.ts";

export function useRpc(definition: RpcDefinition) {
  return useCallback((input: unknown) => rpc(definition.name, input), [definition.name]);
}
export function usePaseo() {
  return {
    providers: { listAvailable: async () => ({ providers: [{ provider: "codex", available: true }, { provider: "claude", available: true }], error: null }) },
    config: { async get() {
      if (launchFixture.profilesDelay) await new Promise((resolve) => setTimeout(resolve, launchFixture.profilesDelay));
      if (launchFixture.profilesError) throw new Error(launchFixture.profilesError);
      return { config: { agentProfiles: structuredClone(launchFixture.profiles) } };
    } },
  };
}
