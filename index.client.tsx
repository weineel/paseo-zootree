import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { messages } from "./client/i18n.ts";
import { BoardScreen } from "./client/board.tsx";
import { zootreeIcon } from "./client/icon.ts";
import { SettingsScreen } from "./client/settings.tsx";

function BoardItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return <SidebarRow label="Zootree" icon={zootreeIcon} active={currentScreen?.screenId === "board"}
    onPress={() => openScreen({ screenId: "board" })} />;
}

export default function contribute(client: PluginClientContext) {
  const screen = client.addScreen({
    id: "board", title: "Zootree",
    Component: (props) => <BoardScreen {...props} openSettings={() => client.openSettings("settings")} />,
  });
  const sidebar = client.addSidebarHeaderItem({ id: "board", title: "Zootree", Component: BoardItem });
  const settings = client.addSettingsScreen({ id: "settings", title: messages.message("settings.title"), icon: "Settings", Component: SettingsScreen });
  return () => { settings(); sidebar(); screen(); };
}
