import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { BoardScreen } from "./client/board.tsx";
import { SettingsScreen } from "./client/settings.tsx";

function BoardItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return <SidebarRow label="Zootree 看板" icon="LayoutGrid" active={currentScreen?.screenId === "board"}
    onPress={() => openScreen({ screenId: "board" })} />;
}

export default function contribute(client: PluginClientContext) {
  const screen = client.addScreen({
    id: "board", title: "Zootree 看板",
    Component: (props) => <BoardScreen {...props} openSettings={() => client.openSettings("settings")} />,
  });
  const sidebar = client.addSidebarHeaderItem({ id: "board", title: "Zootree 看板", Component: BoardItem });
  const settings = client.addSettingsScreen({ id: "settings", title: "Zootree 设置", icon: "Settings", Component: SettingsScreen });
  return () => { settings(); sidebar(); screen(); };
}
