import { Modal, ScrollView } from "@getpaseo/plugin/client/ui";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { BackHandler, Pressable, View, type ScrollView as NativeScrollView } from "react-native";
import type { Action, BoardOperation } from "../shared/rpc.ts";
import { isOperationConfirmation } from "./layout-model.ts";
import { tokens } from "./design-system.ts";
import { Button, Glyph, Label, ModalScope, Row, useColors, useModalDismiss, useModalScope, usePalette, useUi } from "./ui.tsx";
import { focusView, useDialogFocus } from "./web.ts";

const actionLabels: Record<Action["kind"], string> = {
  "save-backlog": "保存 Backlog", "delete-backlog": "删除 Backlog", create: "创建 TODO", review: "更新任务标记",
  start: "启动任务", open: "打开工作区", retry: "重试 Paseo 步骤", done: "完成任务", cancel: "取消任务", delete: "删除取消任务", reopen: "重开任务",
};
const needsConfirmation = (job: BoardOperation) => isOperationConfirmation(job.result);

/** Only failures observed after the first board read produce an unread alert. */
export function useOperationAlerts(operations: BoardOperation[] | undefined, reading: boolean) {
  const previous = useRef<Map<string, string> | null>(null);
  const [unread, setUnread] = useState<string[]>([]);
  useEffect(() => {
    if (!operations) return;
    const before = previous.current;
    const failed = before ? operations.filter((job) => job.result?.state === "error" && before.get(job.id) !== "error").map((job) => job.id) : [];
    previous.current = new Map(operations.map((job) => [job.id, job.result?.state ?? "running"]));
    setUnread((current) => {
      const next = reading ? [] : [...current.filter((id) => operations.some((job) => job.id === id && job.result?.state === "error")), ...failed];
      return current.length === next.length && current.every((id, index) => id === next[index]) ? current : next;
    });
  }, [operations, reading]);
  return { running: operations?.filter((job) => !job.result).length ?? 0,
    confirmation: operations?.some(needsConfirmation) ?? false, failed: unread.length > 0 };
}

export function OperationRecordsButton({ alerts, elementRef, onPress }: {
  alerts: ReturnType<typeof useOperationAlerts>; elementRef: RefObject<View | null>; onPress: () => void;
}) {
  const c = useColors();
  return <View style={{ position: "relative" }}>
    <Button testID="zootree-operations-trigger" elementRef={elementRef} label="操作记录" icon="History" iconOnly kind="plain" onPress={onPress} />
    {!!alerts.running && <View pointerEvents="none" testID="zootree-operations-count" accessible accessibilityLabel={`${alerts.running} 个操作处理中`}
      style={{ position: "absolute", top: -3, right: -4, minWidth: 16, paddingHorizontal: 3, borderRadius: 8, alignItems: "center", backgroundColor: c.accent }}>
      <Label size={10} bold style={{ color: c.accentForeground }}>{alerts.running > 99 ? "99+" : alerts.running}</Label>
    </View>}
    {(alerts.confirmation || alerts.failed) && <View pointerEvents="none" testID="zootree-operations-alert" accessible
      accessibilityLabel={[alerts.confirmation && "有操作需要确认", alerts.failed && "有新的失败操作"].filter(Boolean).join("，")}
      style={{ position: "absolute", bottom: 1, right: 1, width: 8, height: 8, borderRadius: 4,
        backgroundColor: alerts.failed ? c.statusDanger : c.statusWarning, borderWidth: 1, borderColor: c.surface0 }} />}
  </View>;
}

export function OperationRecords({ operations, busy, anchor, screen, screenWidth, scroll, onClose, onResult, onStop }: {
  operations: BoardOperation[]; busy: boolean; anchor: RefObject<View | null>; screen: RefObject<View | null>; scroll: RefObject<number>;
  screenWidth: number;
  onClose: () => void; onResult: (job: BoardOperation) => void; onStop: (id: string) => void;
}) {
  const ui = useUi(), c = useColors(), look = usePalette(), scope = useModalScope();
  const root = useRef<View>(null), closeButton = useRef<View>(null), list = useRef<NativeScrollView>(null), restored = useRef(false);
  const viewportReady = useRef(false), contentReady = useRef(false);
  const lifecycle = useMemo(() => ({ active: true }), [ui.compact]);
  const [point, setPoint] = useState({ top: 56, right: 12, width: tokens.operations.width as number, height: tokens.operations.maxHeight as number });
  useModalDismiss(true, onClose);
  useDialogFocus(root, !ui.compact);
  useLayoutEffect(() => {
    lifecycle.active = true; restored.current = false; viewportReady.current = false; contentReady.current = false;
    return () => { lifecycle.active = false; };
  }, [lifecycle]);
  const restoreScroll = () => {
    if (!lifecycle.active || restored.current || !viewportReady.current || !contentReady.current) return;
    restored.current = true;
    list.current?.scrollTo({ y: scroll.current, animated: false });
  };
  useEffect(() => {
    const timer = setTimeout(() => focusView(closeButton.current), 0);
    return () => clearTimeout(timer);
  }, [ui.compact]);
  useEffect(() => {
    if (ui.compact) return;
    const back = BackHandler.addEventListener("hardwareBackPress", () => { onClose(); return true; });
    return () => back.remove();
  }, [ui.compact, onClose]);
  useEffect(() => {
    if (ui.compact) return;
    screen.current?.measureInWindow((rx, ry, width, height) => {
      anchor.current?.measureInWindow((x, y, w, h) => {
        const inset = tokens.operations.inset, panelWidth = Math.min(tokens.operations.width, width - inset * 2);
        const top = Math.max(inset, Math.min(y - ry + h + inset, height - inset - 100));
        setPoint({ top, right: Math.max(inset, Math.min(width - panelWidth - inset, width - (x - rx + w))),
          width: panelWidth, height: Math.min(tokens.operations.maxHeight, height - top - inset) });
      });
    });
  }, [ui.compact, ui.height, screenWidth, anchor, screen]);
  const recent = [...operations].reverse();
  const prioritized = [...recent.filter((job) => !job.result || needsConfirmation(job)), ...recent.filter((job) => job.result && !needsConfirmation(job))];
  const content = <View ref={root} testID="zootree-operations" role={ui.compact ? undefined : "dialog"} accessibilityLabel="操作记录"
    accessibilityViewIsModal aria-modal={ui.compact ? undefined : true} style={{ flex: 1, minHeight: 0 }}>
    <Row style={{ padding: 12, borderBottomWidth: .5, borderColor: c.border, justifyContent: "space-between", flexWrap: "nowrap" }}>
      {ui.compact ? <Label muted variant="small">共 {operations.length} 条记录</Label>
        : <Label bold>操作记录 <Label muted variant="small">{operations.length}</Label></Label>}
      {!ui.compact && <Button elementRef={closeButton} label="关闭操作记录" icon="X" iconOnly kind="plain" onPress={onClose} />}
    </Row>
    <ScrollView ref={list} testID="zootree-operations-list" style={{ flex: 1, minHeight: 0 }} contentContainerStyle={{ padding: 12, gap: 8 }}
      onLayout={(event) => { if (lifecycle.active) { viewportReady.current = event.nativeEvent.layout.height > 0; restoreScroll(); } }}
      onContentSizeChange={(_width, height) => { if (lifecycle.active) { contentReady.current = height > 0; restoreScroll(); } }}
      onScroll={(event) => {
        // A detached host sheet can emit its final scroll event after its owner unmounts.
        if (!lifecycle.active) return;
        if (restored.current) scroll.current = event.nativeEvent.contentOffset.y;
        ui.hideHint();
      }} scrollEventThrottle={16}>
      {!prioritized.length && <View style={{ padding: 24, alignItems: "center" }}><Label muted>暂无操作记录</Label></View>}
      {prioritized.map((job) => {
        const confirmation = needsConfirmation(job), failed = job.result?.state === "error";
        const status = !job.result ? "处理中" : confirmation ? "需要确认" : failed ? "未完成" : "已结束";
        return <View key={job.id} testID={`zootree-operation-${job.id}`} style={{ gap: 8, padding: 12,
          borderWidth: .5, borderColor: failed ? look.failedBorder : c.border, borderRadius: tokens.radius.card, backgroundColor: failed ? look.failed : look.card }}>
          <Row style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
            <Glyph name={!job.result ? "Loader" : confirmation || failed ? "CircleAlert" : "CircleCheck"}
              color={failed ? c.statusDanger : confirmation ? c.statusWarning : c.foregroundMuted} />
            <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
              <Label bold lines={2}>{actionLabels[job.input.kind]}</Label>
              <Label muted mono variant="small" lines={2}>{"name" in job.input ? job.input.name : "title" in job.input ? job.input.title : "Backlog"}</Label>
            </View>
            <Label variant="small" danger={failed} muted={!confirmation && !failed}>{status}</Label>
          </Row>
          <Row style={{ justifyContent: "flex-end" }}>
            {!job.result && job.operationId && <Button label="请求停止" icon="Square" danger small disabled={busy} onPress={() => onStop(job.id)} />}
            <Button label={!job.result ? "查看进度" : confirmation ? "查看确认" : "查看结果"} small onPress={() => onResult(job)} />
          </Row>
        </View>;
      })}
    </ScrollView>
  </View>;
  if (ui.compact) return <Modal title="操作记录" open onOpenChange={(open) => { if (!open) onClose(); }}>
    <Modal.Content scrollable={false} style={{ flex: 1 }} contentContainerStyle={{ flex: 1, minHeight: 0, padding: 0, gap: 0 }}>
      <ModalScope value={scope}>{content}</ModalScope>
    </Modal.Content>
  </Modal>;
  return <View style={{ position: "absolute", inset: 0, zIndex: 200 }}>
    <Pressable testID="zootree-operations-backdrop" tabIndex={-1} accessible={false} onPress={onClose} style={{ position: "absolute", inset: 0 }} />
    <View style={{ position: "absolute", ...point, borderRadius: tokens.radius.menu, borderWidth: .5, borderColor: c.border,
      backgroundColor: c.surface0, overflow: "hidden", shadowColor: look.shadow.color, shadowOpacity: look.dark ? .45 : .15,
      shadowRadius: 16, shadowOffset: { width: 0, height: 4 } }}>{content}</View>
  </View>;
}
