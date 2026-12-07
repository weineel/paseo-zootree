import { useLocale } from "./i18n.ts";
import { Modal, ScrollView } from "@getpaseo/plugin/client/ui";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { BackHandler, Pressable, View, type ScrollView as NativeScrollView } from "react-native";
import type { BoardLog, BoardOperation } from "../shared/rpc.ts";
import { isOperationConfirmation } from "./layout-model.ts";
import { tokens } from "./design-system.ts";
import { Button, Glyph, Label, ModalScope, Row, useColors, useModalDismiss, useModalScope, usePalette, useUi } from "./ui.tsx";
import { focusView, useDialogFocus } from "./web.ts";

const needsConfirmation = (job: BoardOperation) => isOperationConfirmation(job.result);

export function OperationRecordsButton({ unread, elementRef, onPress }: {
  unread: number; elementRef: RefObject<View | null>; onPress: () => void;
}) {
  const { t, locale } = useLocale();
  const c = useColors();
  return <View style={{ position: "relative" }}>
    <Button testID="zootree-operations-trigger" elementRef={elementRef} label={t("log.title")} icon="History" iconOnly danger={unread > 0} kind="plain" onPress={onPress} />
    {unread > 0 && <View pointerEvents="none" testID="zootree-operations-count" accessible accessibilityLabel={t("log.unread", { count: unread })}
      style={{ position: "absolute", top: -3, right: -4, minWidth: 16, paddingHorizontal: 3, borderRadius: 8, alignItems: "center", backgroundColor: c.statusDanger }}>
      <Label size={10} bold style={{ color: c.accentForeground }}>{unread > 99 ? "99+" : unread.toLocaleString(locale)}</Label>
    </View>}
  </View>;
}

export function OperationRecords({ operations, logs, busy, anchor, screen, screenWidth, scroll, onClose, onResult, onStop }: {
  operations: BoardOperation[]; logs: BoardLog[]; busy: boolean; anchor: RefObject<View | null>; screen: RefObject<View | null>; scroll: RefObject<number>;
  screenWidth: number;
  onClose: () => void; onResult: (job: BoardOperation) => void; onStop: (id: string) => void;
}) {
  const { t, locale, render } = useLocale();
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
  const jobs = new Map(operations.map((job) => [job.id, job]));
  const active = (entry: BoardLog) => { const job = entry.operationRecordId ? jobs.get(entry.operationRecordId) : undefined; return !!job && (!job.result || needsConfirmation(job)); };
  const prioritized = [...logs.filter(active), ...logs.filter((entry) => !active(entry))];
  const content = <View ref={root} testID="zootree-operations" role={ui.compact ? undefined : "dialog"} accessibilityLabel={t("log.title")}
    accessibilityViewIsModal aria-modal={ui.compact ? undefined : true} style={{ flex: 1, minHeight: 0 }}>
    <Row style={{ padding: 12, borderBottomWidth: .5, borderColor: c.border, justifyContent: "space-between", flexWrap: "nowrap" }}>
      {ui.compact ? <Label muted variant="small">{t("log.total", { count: logs.length })}</Label>
        : <Label bold>{t("log.title")}<Label muted variant="small">{logs.length.toLocaleString(locale)}</Label></Label>}
      {!ui.compact && <Button elementRef={closeButton} label={t("log.close")} icon="X" iconOnly kind="plain" onPress={onClose} />}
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
      {!prioritized.length && <View style={{ padding: 24, alignItems: "center" }}><Label muted>{t("log.empty")}</Label></View>}
      {prioritized.map((entry) => {
        const job = entry.operationRecordId ? jobs.get(entry.operationRecordId) : undefined;
        const confirmation = job && needsConfirmation(job), failed = entry.severity === "error", warning = entry.severity === "warning";
        const color = failed ? c.statusDanger : warning ? c.statusWarning : c.foregroundMuted;
        const status = job ? !job.result ? t("log.running") : confirmation ? t("log.confirmation") : job.result.state === "error" ? t("log.failed") : t("log.ended") : warning ? t("log.warning") : failed ? t("log.error") : "";
        return <View key={entry.id} testID={job ? `zootree-operation-${job.id}` : `zootree-log-${entry.id}`}
          {...(ui.platform === "web" ? { dataSet: { severity: entry.severity } } : {})}
          style={{ gap: 8, padding: 12, borderWidth: .5, borderColor: failed ? look.failedBorder : warning ? c.statusWarning : c.border,
            borderRadius: tokens.radius.card, backgroundColor: failed ? look.failed : look.card }}>
          <Row style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
            <Glyph name={job && !job.result ? "Loader" : warning || failed || confirmation ? "CircleAlert" : "CircleCheck"} color={color} />
            <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
              <Label bold lines={2} style={{ color: failed || warning ? color : c.foreground }}>{render(entry.title)}</Label>
              {job && typeof entry.title === "string" && <Label muted mono variant="small" lines={2}>{"name" in job.input ? job.input.name : "title" in job.input ? job.input.title : "Backlog"}</Label>}
              {!!entry.message && <Label variant="small" selectable style={{ color: failed || warning ? color : c.foregroundMuted }}>{render(entry.message)}</Label>}
              <Label muted variant="small">{new Date(entry.createdAt).toLocaleString(locale)}</Label>
            </View>
            {!!status && <Label variant="small" style={{ color }}>{status}</Label>}
          </Row>
          {job && <Row style={{ justifyContent: "flex-end" }}>
            {!job.result && job.operationId && <Button label={t("operation.requestStop")} icon="Square" danger small disabled={busy} onPress={() => onStop(job.id)} />}
            <Button label={!job.result ? t("log.viewProgress") : confirmation ? t("log.viewConfirmation") : t("log.viewResult")} small onPress={() => onResult(job)} />
          </Row>}
        </View>;
      })}
    </ScrollView>
  </View>;
  if (ui.compact) return <Modal title={t("log.title")} open onOpenChange={(open) => { if (!open) onClose(); }}>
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
