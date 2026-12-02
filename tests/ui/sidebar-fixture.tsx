import { useState, type ComponentType } from "react";
import type { PluginClientContext, PluginSidebarItemContribution, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import contribute from "../../index.client.tsx";

let sidebar: ComponentType<PluginSidebarItemProps> | undefined;
const client = {
  addScreen: () => () => {},
  addSettingsScreen: () => () => {},
  addSidebarHeaderItem: ({ Component }: PluginSidebarItemContribution) => { sidebar = Component; return () => {}; },
};
contribute(client as unknown as PluginClientContext);

const colors = {
  light: { surface0: "#ffffff", surface1: "#f5f5f4", surface2: "#eeeeed", border: "#dededb", foreground: "#242522", foregroundMuted: "#777973", accent: "#5b68c9", accentForeground: "#ffffff", statusSuccess: "#2c8a66", statusWarning: "#a87320", statusDanger: "#cb4545" },
  dark: { surface0: "#151815", surface1: "#1b1e1b", surface2: "#242824", border: "#343a34", foreground: "#e7ebe5", foregroundMuted: "#9ca39b", accent: "#969fe6", accentForeground: "#171a24", statusSuccess: "#71c59f", statusWarning: "#dfb566", statusDanger: "#ee9290" },
};

export function SidebarFixture() {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [current, setCurrent] = useState(false);
  const Sidebar = sidebar;
  if (!Sidebar) throw new Error("插件没有注册侧栏入口");
  return <main style={{ background: colors[theme].surface0, color: colors[theme].foreground, height: "100%",
    "--fixture-accent": colors[theme].accent, "--fixture-text": colors[theme].foreground } as React.CSSProperties}>
    <button onClick={() => setTheme(theme === "light" ? "dark" : "light")}>切换主题</button>
    <button onClick={() => setCurrent(false)}>离开看板</button>
    <Sidebar theme={{ colors: colors[theme] }} host={{ id: "test", label: "测试主机" }} layout={{ compact: false, platform: "web" }}
      currentScreen={current ? { screenId: "board", params: {} } : null}
      openScreen={({ screenId }) => { if (screenId === "board") setCurrent(true); }} openPopover={() => {}} />
  </main>;
}
