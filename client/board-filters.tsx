import { Modal, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Modal as NativeModal, Pressable, View, useWindowDimensions } from "react-native";
import type { BoardFilter, BoardQuery } from "../shared/rpc.ts";
import { tokens } from "./design-system.ts";
import { emptyFilter } from "./board-query-state.ts";
import { Button, Glyph, Label, ModalScope, Row, Toggle, useColors, useModalDismiss, useModalScope, useUi } from "./ui.tsx";
import { focusView, useDialogFocus } from "./web.ts";

export function BoardFilters({ filter, options, supported, narrow, onChange }: {
  filter: BoardFilter; options: BoardQuery["filterRepos"]; supported: boolean | null; narrow: boolean; onChange: (value: BoardFilter) => void;
}) {
  const c = useColors(), ui = useUi(), scope = useModalScope(), dimensions = useWindowDimensions();
  const [focused, setFocused] = useState(false);
  const [open, setOpen] = useState(false), [point, setPoint] = useState({ top: 54, left: 12 });
  const anchor = useRef<View>(null), panel = useRef<View>(null), closeButton = useRef<View>(null);
  useEffect(() => { if (!open || ui.compact) return; const timer = setTimeout(() => focusView(closeButton.current), 0); return () => clearTimeout(timer); }, [open, ui.compact]);
  const close = () => { setOpen(false); setTimeout(() => focusView(anchor.current), 0); };
  useModalDismiss(open && !ui.compact, close); useDialogFocus(panel, open && !ui.compact);
  const show = () => {
    anchor.current?.measureInWindow((x, y, width, height) => setPoint({ top: Math.min(y + height + 8, dimensions.height - 200), left: Math.max(12, Math.min(x + width - 320, dimensions.width - 332)) }));
    setOpen(true);
  };
  const count = filter.repos.length + Number(filter.unassigned), enabled = !!filter.keyword || count > 0;
  const search = <View style={{ flex: 1, minWidth: 80, flexDirection: "row", alignItems: "center", gap: 6, borderWidth: .5,
    borderColor: focused ? c.accent : c.border, backgroundColor: c.surface1, borderRadius: 8, paddingLeft: 10, paddingRight: 4, minHeight: ui.touch ? 44 : 32 }}>
    <Glyph name="Search" muted size={14} />
    <TextInput accessibilityLabel="任务关键词" placeholder="搜索标题、名称或描述" value={filter.keyword} editable={supported === true}
      accessibilityState={{ disabled: !supported }} aria-disabled={!supported}
      onChangeText={(keyword) => onChange({ ...filter, keyword })} autoCapitalize="none" autoCorrect={false}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      style={{ flex: 1, minWidth: 0, color: c.foreground, fontSize: Math.round(tokens.type.body[0] * ui.scale),
        lineHeight: Math.round(tokens.type.body[1] * ui.scale), paddingVertical: 7, outlineWidth: 0 }} />
    {!!filter.keyword && <Button label="清空关键词" disabled={!supported} icon="X" iconOnly small kind="plain" onPress={() => onChange({ ...filter, keyword: "" })} />}
  </View>;
  const choices = <View style={{ gap: 4 }}>
    {options.map((repo) => <Toggle key={repo.name} label={`${repo.name}${repo.registered ? "" : "（已移除登记）"}`}
      value={filter.repos.includes(repo.name)} disabled={!supported} onChange={(checked) => onChange({ ...filter,
        repos: checked ? [...filter.repos, repo.name] : filter.repos.filter((name) => name !== repo.name) })} />)}
    <Toggle label="未关联仓库" value={filter.unassigned} disabled={!supported} onChange={(unassigned) => onChange({ ...filter, unassigned })} />
  </View>;
  const content = <View testID="zootree-filter-panel" style={{ flex: 1, minHeight: 0 }}>
    <ScrollView style={{ flex: 1, minHeight: 0 }} contentContainerStyle={{ padding: 12, gap: 12 }}>
      {ui.compact && search}
      {supported !== true && <Label muted>{supported === false ? "升级 Zootree 后可使用过滤与分页。" : "暂时无法读取主机，请稍后重试。"}</Label>}
      {choices}
    </ScrollView>
    <Row style={{ padding: 12, borderTopWidth: .5, borderColor: c.border, justifyContent: "space-between" }}>
      <Button label="清空筛选" disabled={!enabled || !supported} small kind="plain" onPress={() => onChange(emptyFilter())} />
      <Button label="完成筛选" primary small onPress={close} />
    </Row>
  </View>;
  return <>
    {ui.compact ? <Button elementRef={anchor} label={enabled ? "筛选（已启用）" : "筛选"} icon="ListFilter" iconOnly kind="plain" selected={enabled}
      disabled={!supported} onPress={show} /> : <Row style={{ flex: 1, minWidth: 0, maxWidth: 700, gap: 8, flexWrap: "nowrap" }}>
      {search}
      <View style={{ position: "relative" }}>
        <Button elementRef={anchor} label={`关联仓库${count ? ` · ${count}` : ""}`} icon="FolderGit2"
          iconOnly={narrow} selected={count > 0} disabled={!supported} kind="plain" small onPress={show} />
        {narrow && count > 0 && <View pointerEvents="none" style={{ position: "absolute", top: -4, right: -4, minWidth: 14, paddingHorizontal: 3,
          borderRadius: 8, alignItems: "center", backgroundColor: c.accent }}><Label size={10} bold style={{ color: c.accentForeground }}>{count}</Label></View>}
      </View>
      {enabled && <Button label="清空筛选" disabled={!supported} icon="X" iconOnly kind="plain" small onPress={() => onChange(emptyFilter())} />}
    </Row>}
    {ui.compact ? <Modal title="看板筛选" open={open} onOpenChange={(value) => { if (!value) close(); }}>
      <Modal.Content scrollable={false} style={{ flex: 1, minHeight: 0 }} contentContainerStyle={{ padding: 0, flex: 1, minHeight: 0 }}>
        <ModalScope value={scope}>{content}</ModalScope>
      </Modal.Content>
    </Modal> : <NativeModal visible={open} transparent animationType="none" accessibilityLabel="关联仓库" onRequestClose={close}>
      <View style={{ flex: 1 }}>
        <Pressable testID="zootree-filter-backdrop" tabIndex={-1} accessible={false} onPress={close} style={{ position: "absolute", inset: 0 }} />
        <View ref={panel} style={{ position: "absolute", ...point, width: 320, maxHeight: Math.min(440, dimensions.height - point.top - 12), height: Math.min(440, 108 + (options.length + 1) * (ui.touch ? 44 : 36), dimensions.height - point.top - 12),
          borderWidth: .5, borderColor: c.border, borderRadius: 12, backgroundColor: c.surface0, overflow: "hidden",
          shadowColor: "#000", shadowOpacity: .12, shadowRadius: 16, shadowOffset: { width: 0, height: 4 } }}>
          <Row style={{ paddingHorizontal: 12, paddingVertical: 8, justifyContent: "space-between" }}><Label bold>关联仓库</Label><Button elementRef={closeButton} label="关闭筛选" icon="X" iconOnly kind="plain" onPress={close} /></Row>
          {content}
        </View>
      </View>
    </NativeModal>}
  </>;
}
