import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { PluginTranslationProvider, PluginTranslationRuntime } from "../../node_modules/@getpaseo/plugin/dist/client/translations.js";
import { ScrollView, useWindowDimensions } from "react-native";
import { SettingsCard, SettingsSection } from "@getpaseo/plugin/client/ui";
import { BoardScreen } from "../../client/board.tsx";
import { SettingsScreen } from "../../client/settings.tsx";
import { SidebarFixture } from "./sidebar-fixture.tsx";
import { actions, board, queryFixture, seedFiltering, branchFixture, deleteFixture, repoFixture, finishOperation, launchFixture, navigations, onRefresh, setDraftDelay, setPending, setRequestDelay } from "./store.ts";

const light = { surface0: "#ffffff", surface1: "#f5f5f4", surface2: "#eeeeed", border: "#dededb", foreground: "#242522", foregroundMuted: "#777973", accent: "#5b68c9", accentForeground: "#ffffff", statusSuccess: "#2c8a66", statusWarning: "#a87320", statusDanger: "#cb4545" };
const dark = { surface0: "#151815", surface1: "#1b1e1b", surface2: "#242824", border: "#343a34", foreground: "#e7ebe5", foregroundMuted: "#9ca39b", accent: "#969fe6", accentForeground: "#171a24", statusSuccess: "#71c59f", statusWarning: "#dfb566", statusDanger: "#ee9290" };
const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
let locale = "zh-CN";
const localeListeners = new Set<() => void>();
const translations = new PluginTranslationRuntime({
  getLocale: () => locale,
  subscribe: (listener) => { localeListeners.add(listener); return () => localeListeners.delete(listener); },
});
function setLocale(value: string) {
  locale = value;
  document.documentElement.lang = value;
  for (const listener of localeListeners) listener();
}
if (window.fixtureFiltering) seedFiltering();
if (window.fixtureInitialOperations) board.operations = window.fixtureInitialOperations;
onRefresh(() => { void client.invalidateQueries(); });
function Fixture() {
  const { width } = useWindowDimensions();
  const [hostId, setHost] = useState("fixture-host");
  queryFixture.hostId = hostId;
  const [screen, setScreen] = useState<"board" | "settings">("board"), [theme, setTheme] = useState("light");
  const colors = theme === "dark" ? dark : light;
  document.documentElement.style.setProperty("--fixture-surface", colors.surface0);
  document.documentElement.style.setProperty("--fixture-text", colors.foreground);
  const props = { theme: { colors }, host: { id: hostId, label: "测试主机" }, layout: { compact: width < 600, platform: "web" as const } };
  Object.assign(window, { fixture: { setLocale, board, queryFixture, setHost, actions, navigations, branchFixture, launchFixture, repoFixture, deleteFixture, setPending, setRequestDelay, setDraftDelay, finishOperation, setTheme, setScreen, refresh: () => client.invalidateQueries() } });
  return <QueryClientProvider client={client}>
    {screen === "board" ? <BoardScreen {...props} params={{}} openSettings={() => setScreen("settings")}
      navigation={{ openAgent: ({ agentId }) => { navigations.push(agentId); }, openWorkspace: ({ workspaceId }) => { navigations.push(workspaceId); } }} />
      : <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: props.layout.compact ? 16 : 32 }}>
        <SettingsScreen {...props} />
        <SettingsSection title="Details">
          <SettingsCard testID="fixture-plugin-details-card">Plugin version</SettingsCard>
        </SettingsSection>
      </ScrollView>}
  </QueryClientProvider>;
}
createRoot(document.getElementById("root")!).render(<PluginTranslationProvider runtime={translations}>
  {window.location.pathname === "/sidebar" ? <SidebarFixture /> : <Fixture />}
</PluginTranslationProvider>);
