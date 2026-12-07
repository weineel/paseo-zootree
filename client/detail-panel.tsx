import { useLocale } from "./i18n.ts";
import { isArchived } from "../shared/rpc.ts";
import { Modal, ScrollView } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, PanResponder, Pressable, View, type ScrollView as NativeScrollView } from "react-native";
import { Detail } from "./forms.tsx";
import { canOpen, cardDeleteAction, primaryAction, type BoardSession, type Card, type DetailMode } from "./layout-model.ts";
import type { CardAction } from "./board-view.tsx";
import { tokens } from "./design-system.ts";
import { Button, Glyph, Label, ModalScope, Row, TypographyScale, useColors, useModalDismiss, useModalScope, usePalette, useUi } from "./ui.tsx";

type Props = {
  card: Card; open: boolean; mode: DetailMode; width: number; area: number; session: BoardSession; busy: boolean;
  onClose: () => void; onResize: (width: number) => void; onAction: (card: Card, action: CardAction) => void;
  index: number; count: number; onStep: (direction: number) => void;
};

export function DetailPanel(props: Props) {
  const { t, rtl } = useLocale();
  const ui = useUi(), c = useColors(), look = usePalette();
  const scope = useModalScope();
  useModalDismiss(ui.compact && props.open, props.onClose);
  const [present, setPresent] = useState(props.open), [full, setFull] = useState(false);
  const animation = useRef(new Animated.Value(0)).current;
  const latest = useRef(props); latest.current = props;
  useEffect(() => {
    if (props.open) setPresent(true);
    const motion = Animated.timing(animation, { toValue: props.open ? 1 : 0, duration: ui.reducedMotion ? 0 : props.open ? tokens.motion.sheet : tokens.motion.leave,
      easing: Easing.bezier(.2, 0, 0, 1), useNativeDriver: ui.platform !== "web" });
    motion.start(({ finished }) => { if (finished && !props.open) { setPresent(false); setFull(false); } });
    return () => motion.stop();
  }, [props.open, ui.reducedMotion]);
  const startWidth = useRef(props.width), click = useRef(0);
  const resize = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 3,
    onPanResponderGrant: () => { startWidth.current = latest.current.width; },
    onPanResponderMove: (_, g) => latest.current.onResize(Math.max(tokens.detail.min, Math.min(tokens.detail.max, startWidth.current + (rtl ? g.dx : -g.dx)))),
  }), [rtl]);
  const currentFull = useRef(full); currentFull.current = full;
  const handle = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 8 && Math.abs(g.dy) > Math.abs(g.dx),
    onPanResponderRelease: (_, g) => {
      if (g.dy > tokens.sheet.dragDistance || g.vy > tokens.sheet.flick) {
        if (currentFull.current) setFull(false); else latest.current.onClose();
      } else if (g.dy < -tokens.sheet.dragDistance || g.vy < -tokens.sheet.flick) setFull(true);
    },
  }), []);
  const content = <TypographyScale factor={ui.platform !== "web" && props.mode === "floating" ? tokens.detail.tablet.typeScale : 1}><DetailBody key={props.card.key} {...props} /></TypographyScale>;
  if (ui.compact) return <Modal title={t("detail.title")} open={props.open} onOpenChange={(open) => { if (!open) props.onClose(); }}>
    <Modal.Content scrollable={false} style={{ flex: 1 }} contentContainerStyle={{ flex: 1, minHeight: 0, padding: 0, gap: 0 }}><ModalScope value={scope}>{content}</ModalScope></Modal.Content>
  </Modal>;
  if (!present) return null;
  const sheet = props.mode === "sheet";
  return <Animated.View accessibilityElementsHidden={!props.open} pointerEvents={props.open ? "auto" : "none"}
    testID="zootree-detail-panel" style={{ backgroundColor: c.surface0, minHeight: 0, flexShrink: 0, zIndex: 20,
      borderRadius: props.mode === "sheet" ? 0 : tokens.radius.detail,
      ...(props.mode === "inline" ? { width: props.width, marginStart: tokens.detail.gap } : sheet
        ? { position: "absolute", bottom: 0, left: 0, right: 0, height: full ? props.area - tokens.sheet.fullGap : Math.round(props.area * tokens.sheet.half) }
        : { position: "absolute", top: 0, end: 0, bottom: 0, width: props.width }),
      borderColor: c.border, borderStartWidth: sheet ? 0 : .5, borderTopWidth: sheet ? .5 : 0,
      shadowColor: "#000", shadowOpacity: look.dark ? .35 : .12, shadowRadius: 12, shadowOffset: { width: rtl ? 4 : -4, height: 0 },
      opacity: animation, transform: ui.reducedMotion ? [] : [{ translateY: animation.interpolate({ inputRange: [0, 1], outputRange: [sheet ? tokens.motion.offset : tokens.space.sm, 0] }) }],
    }}>
    {sheet && <View {...handle.panHandlers}><Pressable accessibilityRole="button" accessibilityLabel={full ? t("detail.collapse") : t("detail.expand")}
      onPress={() => setFull((value) => !value)} style={{ minHeight: 44, alignItems: "center", justifyContent: "center" }}>
      <View style={{ width: tokens.sheet.handleWidth, height: tokens.sheet.handleHeight, borderRadius: tokens.sheet.handleHeight / 2, backgroundColor: c.foregroundMuted }} />
    </Pressable></View>}
    {content}
    {!sheet && ui.platform === "web" && !ui.touch && <View {...resize.panHandlers} style={{ position: "absolute", top: 0, bottom: 0, start: -4, width: 8 }}>
      <Pressable accessibilityRole="adjustable" accessibilityLabel={t("detail.resize")} onPress={() => {
        const now = Date.now(); if (now - click.current < 300) props.onResize(tokens.detail.width); click.current = now;
      }} style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
        <View style={{ width: 2, height: 40, borderRadius: 1, backgroundColor: c.foregroundMuted, opacity: .25 }} />
      </Pressable>
    </View>}
  </Animated.View>;
}

function DetailBody({ card, session, busy, onClose, onAction, index, count, onStep }: Props) {
  const { t, rtl, locale } = useLocale();
  const c = useColors(), ui = useUi();
  const scroll = useRef<NativeScrollView>(null), restored = useRef(false);
  const item = card.kind === "task" ? card.task : card.draft, primary = primaryAction(card);
  const archived = card.kind === "task" && isArchived(card.task);
  const secondary: { label: string; kind: CardAction; icon: string; danger?: boolean }[] = card.kind === "backlog"
    ? [{ label: t("action.edit"), kind: "edit", icon: "Pencil" }]
    : [
      ...(canOpen(card.task) && primary.kind !== "open" ? [{ label: t("action.open"), kind: "open" as const, icon: "ArrowUpRight" }] : []),
      ...(card.task.status === "in_progress" ? [{ label: t("action.finish"), kind: "done" as const, icon: "CircleCheck" }] : []),
      ...(archived && primary.kind !== "reopen" ? [{ label: t("action.reopen"), kind: "reopen" as const, icon: "RotateCcw" }] : []),
      ...(!archived ? [{ label: t("action.cancelTask"), kind: "cancel" as const, icon: "CircleSlash", danger: true }] : []),
    ];
  const deletion = cardDeleteAction(card);
  if (deletion) secondary.push({ ...deletion, label: t(deletion.labelKey) });
  return <View testID="zootree-details" style={{ flex: 1, minHeight: 0 }}>
    <Row style={{ paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: .5, borderColor: c.border, justifyContent: "space-between" }}>
      <Row style={{ gap: 4 }}><Button icon={rtl ? "ChevronRight" : "ChevronLeft"} iconOnly kind="plain" label={t("detail.previous")} disabled={index <= 0} onPress={() => onStep(-1)} />
        <Label muted variant="small">{(index + 1).toLocaleString(locale)} / {count.toLocaleString(locale)}</Label><Button icon={rtl ? "ChevronLeft" : "ChevronRight"} iconOnly kind="plain" label={t("detail.next")} disabled={index >= count - 1} onPress={() => onStep(1)} /></Row>
      {!ui.compact && <Button icon="X" iconOnly kind="plain" label={t("detail.close")} onPress={onClose} />}
    </Row>
    <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={{ padding: ui.compact ? 12 : 16, gap: 20 }}
      onContentSizeChange={() => { if (!restored.current) { scroll.current?.scrollTo({ y: session.detailsScroll[card.key] ?? 0, animated: false }); restored.current = true; } }}
      onScroll={(event) => { session.detailsScroll[card.key] = event.nativeEvent.contentOffset.y; ui.hideHint(); }} scrollEventThrottle={100}>
      <View style={{ gap: 8 }}>
        <Row><Glyph name={card.kind === "backlog" ? "Inbox" : "CircleDot"} muted size={14} /><Label variant="small" muted>{t(`lane.${card.kind === "backlog" ? "backlog" : card.task.status}`)}</Label></Row>
        <Label bold variant="xl" selectable>{item.title}</Label>
      </View>
      {card.kind === "backlog" ? <View style={{ gap: 8 }}><Label bold>{t("detail.description")}</Label><Label selectable muted={!card.draft.description}>{card.draft.description || t("detail.noDescription")}</Label></View>
        : <Detail task={card.task} />}
    </ScrollView>
    <Row style={{ padding: 12, borderTopWidth: .5, borderColor: c.border, justifyContent: "flex-end" }}>
      {secondary.map((action) => <Button key={action.kind} label={action.label} icon={action.icon} danger={action.danger} disabled={busy} small onPress={() => onAction(card, action.kind)} />)}
      <Button label={t(primary.labelKey)} icon={primary.icon} kind="outline" small disabled={busy} onPress={() => onAction(card, primary.kind)} />
    </Row>
  </View>;
}
