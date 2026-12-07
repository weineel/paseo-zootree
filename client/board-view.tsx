import { useLocale } from "./i18n.ts";
import { ScrollView } from "@getpaseo/plugin/client/ui";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, PanResponder, Pressable, View, type ScrollView as NativeScrollView } from "react-native";
import type { BoardQuery, BoardLog, BoardFilter, BoardOperation } from "../shared/rpc.ts";
import { boardLanes, boardSession, canOpen, detailMode, detailWidth, initialLane, laneWidth, moveFocus, type Card, type DetailMode, type Lane, type LaneId } from "./layout-model.ts";
import { tokens } from "./design-system.ts";
import { Button, Glyph, Label, Row, usePalette, useUi } from "./ui.tsx";
import { TaskCard } from "./task-card.tsx";
import { DetailPanel } from "./detail-panel.tsx";
import { TaskMenu } from "./task-menu.tsx";
import { OperationRecords, OperationRecordsButton } from "./operation-records.tsx";
import { BoardFilters } from "./board-filters.tsx";
import { focusView, revealView, useBoardKeys, useLayoutMotion } from "./web.ts";
import type { ReactNode } from "react";

export type CardAction = "create" | "edit" | "start" | "open" | "done" | "cancel" | "reopen" | "retry" | "delete";
export type BoardViewProps = {
  host: { id: string; label: string }; board?: BoardQuery; loading: boolean; refreshing: boolean; busy: boolean; blocked: boolean;
  restoreFocus: number; filter: BoardFilter; onFilterChange: (value: BoardFilter) => void; filterEpoch: number;
  onLoadMore: (lane: LaneId) => void; logs: BoardLog[]; unreadExceptions: number;
  recordsOpen: boolean; onRecordsOpenChange: (open: boolean) => void;
  onRefresh: () => void; onSettings: () => void; onNewBacklog: () => void; onNewTask: () => void;
  onAction: (card: Card, action: CardAction) => void; onResult: (job: BoardOperation) => void; onStop: (id: string) => void;
};

export function BoardView({ board, host, busy, blocked, restoreFocus, recordsOpen, onRecordsOpenChange, onAction, onNewBacklog, onNewTask, onSettings, onRefresh, onResult, onStop, loading, refreshing, filter, onFilterChange, filterEpoch, onLoadMore, logs, unreadExceptions }: BoardViewProps) {
  const { t, locale, rtl } = useLocale();
  const look = usePalette(), ui = useUi();
  const session = useMemo(() => boardSession(host.id), [host.id]);
  const columns = useMemo(() => board ? boardLanes(board) : [], [board]);
  const [active, setActive] = useState<LaneId>(session.lane ?? "pending");
  const [width, setWidth] = useState(1200);
  const [area, setArea] = useState(700), [selected, setSelected] = useState(session.selected), [open, setOpen] = useState(session.detailsOpen);
  const [focus, setFocus] = useState(session.focus), [keyboard, setKeyboard] = useState(false), [preferredWidth, setPreferredWidth] = useState(session.detailWidth);
  const [menu, setMenu] = useState<{ key: string; x: number; y: number } | null>(null);
  const root = useRef<View>(null), cards = useRef(new Map<string, View>()), previousMode = useRef<DetailMode | null>(null);
  const newBacklog = useRef<View>(null), newTask = useRef<View>(null), returnTo = useRef<string | null>(null);
  const recordsButton = useRef<View>(null), recordsScroll = useRef(0);
  const tabs = useRef<NativeScrollView>(null), horizontal = useRef<NativeScrollView>(null), pager = useRef<NativeScrollView>(null);
  const tabViews = useRef(new Map<LaneId, View>()), tabPositions = useRef(new Map<LaneId, number>()), laneAnimation = useRef(new Animated.Value(1)).current;
  const latest = useRef({ columns, active, locked: blocked || !!menu || recordsOpen }); latest.current = { columns, active, locked: blocked || !!menu || recordsOpen };
  const nativeColumns = rtl ? [...columns].reverse() : columns;
  const nativeIndex = (id: LaneId) => nativeColumns.findIndex((lane) => lane.id === id);
  const allCards = columns.flatMap((lane) => lane.cards), selectedCard = allCards.find((card) => card.key === selected);
  const mode = detailMode(width, previousMode.current); previousMode.current = mode;
  const tabletFloat = ui.platform !== "web" && !ui.compact && mode === "floating";
  const tablet = tokens.detail.tablet;
  const panelWidth = tabletFloat ? Math.max(tablet.min, Math.min(tablet.max, width - tablet.inset, preferredWidth === tokens.detail.width ? tablet.width : preferredWidth))
    : detailWidth(width - 24, preferredWidth, mode);
  const selectedLane = columns.find((lane) => lane.cards.some((card) => card.key === selected));
  const selectedIndex = selectedLane?.cards.findIndex((card) => card.key === selected) ?? -1;
  const choose = (id: LaneId, scroll = true) => {
    session.lane = id; setActive(id); ui.hideHint();
    if (scroll && ui.platform !== "web") pager.current?.scrollTo({ x: nativeIndex(id) * width, animated: !ui.reducedMotion });
  };
  const capturePositions = useLayoutMotion(cards, columns.map((lane) => lane.cards.map((card) => card.key).join("|")).join("/"), `${width}:${open}:${preferredWidth}`, ui.reducedMotion);
  const closeDetails = () => {
    session.detailsOpen = false; setOpen(false);
    setTimeout(() => focusView(cards.current.get(selected ?? "") ?? root.current), 0);
  };
  const selectCard = (card: Card) => {
    session.selected = card.key; session.focus = card.key; session.detailsOpen = true;
    setSelected(card.key); setFocus(card.key); setOpen(true);
    if (!ui.compact) setTimeout(() => focusView(cards.current.get(card.key), true), 0);
  };
  const performAction = (card: Card, kind: CardAction) => {
    setMenu(null);
    returnTo.current = card.key;
    if (ui.compact) { session.detailsOpen = false; setOpen(false); }
    onAction(card, kind);
  };
  const closeRecords = () => {
    onRecordsOpenChange(false);
    setTimeout(() => focusView(recordsButton.current), 0);
  };
  useBoardKeys(root, (event) => {
    if (blocked || recordsOpen) return false;
    if (menu) { if (event.key === "Escape") { setMenu(null); focusView(cards.current.get(menu.key)); return true; } return false; }
    const card = allCards.find((entry) => entry.key === (focus ?? selected));
    if (event.key === "Escape") {
      if (open) closeDetails(); else { session.selected = null; setSelected(null); }
      return true;
    }
    if (event.key === " " && card) {
      if (open && selected === card.key) closeDetails(); else selectCard(card);
      return true;
    }
    if (event.key === "Enter" && card) {
      if (card.kind === "task" && canOpen(card.task) && !busy) performAction(card, "open");
      return true;
    }
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "j", "k", "h", "l"].includes(event.key)) {
      const key = moveFocus(rtl ? [...columns].reverse() : columns, focus ?? selected, event.key), next = allCards.find((entry) => entry.key === key);
      if (next) {
        setKeyboard(true); session.focus = next.key; setFocus(next.key);
        if (open) { session.selected = next.key; setSelected(next.key); }
        const lane = columns.find((lane) => lane.cards.includes(next)); if (ui.compact && lane) choose(lane.id);
        setTimeout(() => focusView(cards.current.get(next.key), true), 0);
      }
      return true;
    }
    return false;
  });
  useEffect(() => {
    if (restoreFocus && !recordsOpen) setTimeout(() => {
      const target = returnTo.current === "new-backlog" ? newBacklog.current : returnTo.current === "new-todo" ? newTask.current : cards.current.get(returnTo.current ?? "");
      focusView(target ?? cards.current.get(session.focus ?? "") ?? root.current);
    }, 0);
  }, [restoreFocus]);
  useEffect(() => {
    if (!board) return;
    if (selected && !selectedCard) { session.selected = null; session.detailsOpen = false; setSelected(null); setOpen(false); }
    if (menu && !allCards.some((card) => card.key === menu.key)) setMenu(null);
    if (focus && !allCards.some((card) => card.key === focus)) { session.focus = null; setFocus(null); }
  }, [board]);
  useEffect(() => {
    if (board && !session.lane) choose(initialLane(columns));
  }, [board]);
  useEffect(() => {
    if (ui.compact && recordsOpen) { session.detailsOpen = false; setOpen(false); }
  }, [ui.compact, recordsOpen, session]);
  useEffect(() => { if (ui.compact && open && selectedLane) choose(selectedLane.id); }, [ui.compact]);
  const revealTab = (id: LaneId) => {
    if (rtl && ui.platform === "web") revealView(tabViews.current.get(id));
    else tabs.current?.scrollTo({ x: Math.max(0, (tabPositions.current.get(id) ?? 0) - 8), animated: !ui.reducedMotion });
  };
  useEffect(() => {
    revealTab(active);
    if (ui.platform === "web") {
      laneAnimation.setValue(ui.reducedMotion ? 1 : 0);
      Animated.timing(laneAnimation, { toValue: 1, duration: ui.reducedMotion ? 0 : tokens.motion.enter, easing: Easing.bezier(.2, 0, 0, 1), useNativeDriver: false }).start();
    }
  }, [active, ui.reducedMotion, rtl]);
  useEffect(() => {
    if (ui.compact) pager.current?.scrollTo({ x: nativeIndex(active) * width, animated: false });
  }, [width, ui.compact, rtl]);
  const swipe = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => ui.compact && !latest.current.locked && Math.abs(g.dx) > 18 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
    onPanResponderRelease: (_, g) => {
      if (Math.abs(g.dx) < 56 || Math.abs(g.dx) < Math.abs(g.dy) * 1.5) return;
      const { columns, active } = latest.current;
      const index = columns.findIndex((lane) => lane.id === active);
      const next = columns[Math.max(0, Math.min(columns.length - 1, index + ((g.dx < 0) !== rtl ? 1 : -1)))];
      if (next) choose(next.id);
    },
  }), [ui.compact, rtl]);
  const columnWidth = laneWidth(width - 24, Math.max(1, ui.scale));
  const openMenu = (card: Card, point?: { x: number; y: number }) => {
    const show = (rx: number, ry: number, rw: number, rh: number) => setMenu({ key: card.key,
      x: Math.max(8, Math.min(rw - 258, (point?.x ?? rx + rw - 270) - rx)),
      y: Math.max(8, Math.min(rh - 260, (point?.y ?? ry + 80) - ry)) });
    root.current?.measureInWindow(show);
  };
  const menuCard = allCards.find((card) => card.key === menu?.key);
  const creationControl = (lane: LaneId) => lane === "backlog" ? <Button elementRef={newBacklog} label={t("board.newBacklog")} icon="Plus" iconOnly kind="plain"
    onPress={() => { returnTo.current = "new-backlog"; choose("backlog", false); onNewBacklog(); }} />
    : lane === "pending" ? <Button elementRef={newTask} label={t("board.newTodo")} icon="Plus" iconOnly kind="plain" disabled={busy || !board || !!board.diagnostics.error}
      onPress={() => { returnTo.current = "new-todo"; choose("pending", false); onNewTask(); }} /> : undefined;
  const renderCard = (card: Card) => <TaskCard key={card.key} card={card} current={selected === card.key && open} highlighted={menu?.key === card.key} keyboardFocus={keyboard && focus === card.key}
    busy={busy || (card.kind === "task" && !!board?.operations.some((job) => !job.result && "name" in job.input && job.input.name === card.task.name))}
    onSelect={() => selectCard(card)} onAction={(kind) => performAction(card, kind)} onMenu={(point) => openMenu(card, point)}
    onFocus={() => { session.focus = card.key; setFocus(card.key); }} register={(node) => { if (node) cards.current.set(card.key, node); else cards.current.delete(card.key); }} />;
  const total = board ? Object.values(board.pages).reduce((sum, page) => sum + page.total, 0) : null;
  const titleWidth = width < 950 ? 140 : 210;
  const toolbarButtonWidth = Math.round((ui.touch ? tokens.control.touch : tokens.control.pointer) * Math.max(1, ui.scale));
  const headerSide = { flexGrow: 1, flexBasis: Math.max(titleWidth, toolbarButtonWidth * 3 + 8), flexShrink: 0 };
  const filtered = !!filter.keyword || filter.repos.length > 0 || filter.unassigned;
  const pageProps = (lane: LaneId) => ({ total: board?.pages[lane].total ?? 0, hasMore: board?.querySupported === true && !!board.pages[lane].hasMore,
    loading: refreshing, filtered, filterEpoch, onLoadMore: () => onLoadMore(lane), onClear: () => onFilterChange({ keyword: "", repos: [], unassigned: false }) });
  return <View ref={root} testID="zootree-screen" tabIndex={-1} style={{ flex: 1, minHeight: 0, backgroundColor: look.page, padding: ui.compact ? 0 : 12 }}
    onStartShouldSetResponderCapture={() => { setKeyboard(false); return false; }} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
    <Row style={{ flexWrap: "nowrap", paddingHorizontal: ui.compact ? 12 : 0, paddingVertical: ui.compact ? 8 : 4, marginBottom: ui.compact ? 0 : 12 }}>
      <View style={ui.compact ? { flex: 1, minWidth: 0, maxWidth: 120 } : headerSide}>
        <View style={{ maxWidth: titleWidth, gap: 2 }}>
          <Label bold variant="lg" lines={1}>Zootree <Label muted variant="small">{total === null ? "—" : t("board.taskCount", { count: total })}</Label></Label>
          <Label muted variant="small" lines={1}>{host.label}{board?.diagnostics.version ? ` · ${board.diagnostics.version}` : ""}</Label>
        </View>
      </View>
      <BoardFilters filter={filter} options={board?.filterRepos ?? []} supported={board?.querySupported ?? null} onChange={onFilterChange} />
      <Row style={{ flexWrap: "nowrap", gap: 4, justifyContent: "flex-end", ...(ui.compact ? { marginLeft: "auto" } : headerSide) }}>
        <Button label={t("common.refresh")} icon="RefreshCw" iconOnly kind="plain" disabled={refreshing} onPress={onRefresh} />
        <OperationRecordsButton unread={unreadExceptions} elementRef={recordsButton} onPress={() => {
          setMenu(null); ui.hideHint();
          onRecordsOpenChange(true);
        }} />
        <Button label={t("board.settings")} icon="Settings" iconOnly kind="plain" onPress={onSettings} />
      </Row>
    </Row>
    {loading && <View style={{ padding: 24 }}><Label muted>{t("board.loading")}</Label></View>}
    {ui.compact && <ScrollView ref={tabs} horizontal accessibilityRole="tablist" showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0, ...(ui.platform !== "web" ? { direction: "ltr" } : {}) }} contentContainerStyle={{ paddingHorizontal: 8, gap: 4, ...(ui.platform !== "web" ? { direction: "ltr" } : {}) }}>
      {(ui.platform === "web" ? columns : nativeColumns).map((lane) => <Pressable key={lane.id}
        ref={(view) => { if (view) tabViews.current.set(lane.id, view); else tabViews.current.delete(lane.id); }} accessibilityRole="tab" accessibilityLabel={`${t(`lane.${lane.id}`)} ${(board?.pages[lane.id].total ?? lane.cards.length).toLocaleString(locale)}`}
        accessibilityState={{ selected: lane.id === active }} aria-selected={lane.id === active} onPress={() => choose(lane.id)}
        onLayout={(event) => { tabPositions.current.set(lane.id, event.nativeEvent.layout.x); if (lane.id === active) revealTab(lane.id); }}
        style={{ minHeight: 44, direction: rtl ? "rtl" : "ltr", flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12,
          borderBottomWidth: 2, borderColor: lane.id === active ? look.stage[lane.id] : "transparent" }}>
        <Glyph name={lane.icon} size={14} color={look.stage[lane.id]} /><Label bold variant="small" muted={lane.id !== active}>{t(`lane.${lane.id}`)}</Label>
        <Label variant="small" muted>{(board?.pages[lane.id].total ?? lane.cards.length).toLocaleString(locale)}</Label>
      </Pressable>)}
    </ScrollView>}
    <View style={{ flex: 1, minHeight: 0, flexDirection: "row", position: "relative" }} onLayout={(event) => setArea(event.nativeEvent.layout.height)}>
    {ui.compact ? ui.platform === "web" ? <Animated.View {...swipe.panHandlers} testID="zootree-mobile-lane" style={{ flex: 1, minHeight: 0,
      opacity: laneAnimation, transform: ui.reducedMotion ? [] : [{ translateX: laneAnimation.interpolate({ inputRange: [0, 1], outputRange: [rtl ? -24 : 24, 0] }) }] }}>
      {columns.filter((lane) => lane.id === active).map((lane) => <LaneColumn key={lane.id} lane={lane} {...pageProps(lane.id)} creationControl={creationControl(lane.id)} session={session} renderCard={renderCard} onBlank={closeDetails} onScroll={capturePositions} />)}
    </Animated.View> : <ScrollView ref={pager} horizontal pagingEnabled directionalLockEnabled nestedScrollEnabled bounces={false}
      scrollEnabled={!menu && !blocked && !recordsOpen} showsHorizontalScrollIndicator={false} style={{ flex: 1, direction: "ltr" }}
      contentContainerStyle={{ direction: "ltr" }}
      onContentSizeChange={() => pager.current?.scrollTo({ x: nativeIndex(active) * width, animated: false })}
      onMomentumScrollEnd={(event) => { const lane = nativeColumns[Math.round(event.nativeEvent.contentOffset.x / width)]; if (lane) choose(lane.id, false); }}>
      {nativeColumns.map((lane) => <View key={lane.id} style={{ width, direction: rtl ? "rtl" : "ltr", height: "100%" }} accessibilityElementsHidden={lane.id !== active}
        importantForAccessibility={lane.id === active ? "auto" : "no-hide-descendants"}>
        <LaneColumn lane={lane} {...pageProps(lane.id)} creationControl={creationControl(lane.id)} session={session} renderCard={renderCard} onBlank={closeDetails} onScroll={capturePositions} />
      </View>)}
    </ScrollView> : <ScrollView ref={horizontal} horizontal style={{ flex: 1 }} contentContainerStyle={{ gap: tokens.lane.gap }}
      onContentSizeChange={() => horizontal.current?.scrollTo({ x: session.horizontal, animated: false })}
      onScroll={(event) => { session.horizontal = event.nativeEvent.contentOffset.x; ui.hideHint(); capturePositions(); }} scrollEventThrottle={100}>
      {columns.map((lane) => <LaneColumn key={lane.id} lane={lane} {...pageProps(lane.id)} creationControl={creationControl(lane.id)} width={columnWidth} session={session} renderCard={renderCard} onBlank={closeDetails} onScroll={capturePositions} />)}
    </ScrollView>}
    {selectedCard && <DetailPanel card={selectedCard} open={open && !(ui.compact && recordsOpen)} mode={mode} width={panelWidth} area={area} session={session} busy={busy}
      onClose={closeDetails} onResize={(value) => { session.detailWidth = value; setPreferredWidth(value); }} onAction={performAction}
      index={selectedIndex} count={selectedLane?.cards.length ?? 0} onStep={(direction) => { const next = selectedLane?.cards[selectedIndex + direction]; if (next) selectCard(next); }} />}
    </View>
    {menu && menuCard && <TaskMenu card={menuCard} point={menu} busy={busy || (menuCard.kind === "task" && !!board?.operations.some((job) => !job.result && "name" in job.input && job.input.name === menuCard.task.name))}
      onClose={() => { setMenu(null); setTimeout(() => focusView(cards.current.get(menu.key)), 0); }}
      onSelect={() => { setMenu(null); selectCard(menuCard); }} onAction={(kind) => performAction(menuCard, kind)} />}
    {recordsOpen && !blocked && <OperationRecords operations={board?.operations ?? []} logs={logs} busy={busy} anchor={recordsButton} screen={root}
      screenWidth={width} scroll={recordsScroll} onClose={closeRecords} onResult={onResult} onStop={onStop} />}
  </View>;
}

function LaneColumn({ lane, width, creationControl, session, renderCard, onBlank, onScroll, total, hasMore, loading, filtered, filterEpoch, onLoadMore, onClear }: {
  total: number; hasMore: boolean; loading: boolean; filtered: boolean; filterEpoch: number; onLoadMore: () => void; onClear: () => void; lane: Lane; width?: number; creationControl?: ReactNode; session: ReturnType<typeof boardSession>; renderCard: (card: Card) => ReactNode; onBlank: () => void; onScroll: () => void }) {
  const { t, locale } = useLocale();
  const look = usePalette(), ui = useUi();
  const scroller = useRef<NativeScrollView>(null), restored = useRef(false);
  const active = useRef(true);
  useLayoutEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const previousFilter = useRef(filterEpoch);
  useEffect(() => { if (previousFilter.current === filterEpoch) return; previousFilter.current = filterEpoch; session.scroll[lane.id] = 0; scroller.current?.scrollTo({ y: 0, animated: false }); }, [filterEpoch]);
  return <View testID={`zootree-column-${lane.id}`} style={{ width, flex: width ? undefined : 1, minHeight: 0, flexShrink: 0,
    backgroundColor: look.lane, borderRadius: ui.compact ? 0 : tokens.radius.lane }}>
    <Row style={{ paddingHorizontal: tokens.space.md, paddingVertical: tokens.space.sm, flexWrap: "nowrap" }}>
      <Glyph name={lane.icon} color={look.stage[lane.id]} /><Label bold>{t(`lane.${lane.id}`)}</Label><Label muted variant="small">{total.toLocaleString(locale)}</Label>
      <View style={{ flex: 1 }} />{creationControl}
    </Row>
    <ScrollView ref={scroller} testID={`zootree-lane-scroll-${lane.id}`} style={{ flex: 1 }} contentContainerStyle={{ padding: ui.compact ? tokens.lane.inset : tokens.space.sm, gap: tokens.lane.cardGap, flexGrow: 1 }}
      onContentSizeChange={() => { if (active.current && !restored.current) { scroller.current?.scrollTo({ y: session.scroll[lane.id] ?? 0, animated: false }); restored.current = true; } }}
      onScroll={(event) => {
        // Web ScrollView can emit a trailing event after this lane unmounts.
        if (!active.current) return;
        if (restored.current) session.scroll[lane.id] = event.nativeEvent.contentOffset.y;
        ui.hideHint(); onScroll();
      }} scrollEventThrottle={100}>
      {lane.cards.map(renderCard)}
      {!lane.cards.length && <View style={{ padding: 24, alignItems: "center", gap: 8 }}><Label muted variant="small">{filtered ? t("board.noMatches") : t("board.empty")}</Label>
        {filtered && <Button label={t("filter.clear")} small onPress={onClear} />}</View>}
      <View style={{ alignItems: "center", gap: 8, paddingVertical: 8 }}>
        <Label muted variant="small">{t("board.loaded", { loaded: lane.cards.length, total })}</Label>
        {hasMore && <Button label={t("board.more")} disabled={loading} small onPress={onLoadMore} />}
      </View>
      <Pressable tabIndex={-1} accessible={false} onPress={onBlank} style={{ flexGrow: 1, minHeight: 24 }} />
    </ScrollView>
  </View>;
}
