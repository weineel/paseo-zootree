import { useLocale } from "./i18n.ts";
import { useRef, useState } from "react";
import { Pressable, View, type ViewStyle } from "react-native";
import { canOpen, lanes, primaryAction, type Card } from "./layout-model.ts";
import { tokens } from "./design-system.ts";
import type { CardAction } from "./board-view.tsx";
import { Button, Glyph, Label, Row, useColors, usePalette, useUi } from "./ui.tsx";

export function TaskCard({ card, current, highlighted, keyboardFocus, busy, onSelect, onAction, onMenu, onFocus, register }: {
  card: Card; current: boolean; highlighted: boolean; keyboardFocus: boolean; busy: boolean;
  onSelect: () => void; onAction: (kind: CardAction) => void; onMenu: (point?: { x: number; y: number }) => void;
  onFocus: () => void; register: (value: View | null) => void;
}) {
  const { t } = useLocale();
  const ui = useUi(), c = useColors(), look = usePalette();
  const [hover, setHover] = useState(false), [focusVisible, setFocusVisible] = useState(false);
  const lastClick = useRef(0);
  const data = card.kind === "task" ? card.task : card.draft;
  const lane = lanes.find((lane) => lane.id === (card.kind === "task" ? card.task.status : "backlog"))!;
  const primary = primaryAction(card), spacing = ui.compact ? tokens.card.compact : tokens.card.pointer;
  const failed = card.kind === "task" && !!card.task.followUp;
  const backgroundColor = highlighted ? look.highlight : current ? look.selected : failed ? look.failed : look.card;
  const showActions = ui.touch || hover || focusVisible || keyboardFocus;
  const status = busy && <Label variant="small" muted>{t("log.working")}</Label>;
  const actions = <View testID="zootree-card-actions" style={{
    display: showActions ? "flex" : "none", flexDirection: "row", gap: 4, alignItems: "center",
    ...(ui.touch ? { marginStart: "auto" } : {
      position: "absolute", right: tokens.space.xs, bottom: tokens.space.xs, zIndex: 1,
      backgroundColor, borderRadius: tokens.radius.control,
    }),
  }}>
    <Button label={t("action.more")} icon="Ellipsis" iconOnly kind="plain" small disabled={busy}
      onPress={(event) => { event?.stopPropagation(); onMenu(event ? { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY } : undefined); }} />
    <Button label={t(primary.labelKey)} icon={primary.icon} small kind="outline" disabled={busy || (primary.kind === "open" && card.kind === "task" && !canOpen(card.task))}
      onPress={(event) => { event?.stopPropagation(); onAction(primary.kind); }} />
  </View>;
  const activate = () => {
    const now = Date.now();
    onSelect();
    if (ui.platform === "web" && !ui.touch && card.kind === "task" && canOpen(card.task) && now - lastClick.current < 300) {
      lastClick.current = 0; if (!busy) onAction("open");
    } else lastClick.current = now;
  };
  const web = ui.platform === "web" ? {
    onMouseEnter: () => setHover(true), onMouseLeave: () => setHover(false),
    onContextMenu: (event: { preventDefault(): void; stopPropagation(): void; clientX: number; clientY: number }) => {
      event.preventDefault(); event.stopPropagation(); onMenu({ x: event.clientX, y: event.clientY });
    },
  } : {};
  return <Pressable {...web} {...(ui.platform === "web" ? { role: "group" as const } : { accessibilityRole: "button" as const })}
    tabIndex={0} ref={register} testID={card.kind === "task" ? `zootree-task-${card.task.name}` : `zootree-backlog-${card.draft.id}`}
    accessibilityLabel={t("detail.openNamed", { task: data.title })} accessibilityState={{ selected: current }} aria-current={current ? true : undefined}
    onPress={activate} onLongPress={(event) => onMenu({ x: event.nativeEvent.pageX, y: event.nativeEvent.pageY })}
    delayLongPress={tokens.motion.longPress}
    onFocus={(event) => {
      const target = event.target as unknown as { matches?: (selector: string) => boolean } | null;
      setFocusVisible(ui.platform === "web" && !!target?.matches?.(":focus-visible"));
      onFocus();
    }}
    onBlur={(event) => {
      const { currentTarget, relatedTarget } = event as unknown as { currentTarget?: { contains?: (target: unknown) => boolean }; relatedTarget?: unknown };
      if (!currentTarget?.contains?.(relatedTarget ?? null)) setFocusVisible(false);
    }}
    onHoverIn={() => { if (ui.platform !== "web") setHover(true); }} onHoverOut={() => { if (ui.platform !== "web") setHover(false); }}
    style={({ pressed }) => ({
      paddingHorizontal: spacing.horizontal, paddingTop: spacing.top, paddingBottom: spacing.bottom, gap: spacing.gap,
      borderRadius: tokens.radius.card, borderWidth: .5,
      borderColor: highlighted || current ? look.selectedBorder : failed ? look.failedBorder : c.border,
      backgroundColor: pressed ? look.highlight : backgroundColor,
      shadowColor: look.shadow.color, shadowOffset: { width: 0, height: hover || pressed ? 2 : 1 },
      shadowRadius: hover || pressed ? 6 : 2, shadowOpacity: hover || pressed ? look.shadow.raisedOpacity : look.shadow.opacity,
      ...(ui.platform === "web" ? { cursor: "pointer", userSelect: "none", outlineStyle: keyboardFocus ? "solid" : "none", outlineWidth: 1,
        outlineColor: c.foregroundMuted, outlineOffset: 2, transitionProperty: "background-color,border-color,box-shadow", transitionDuration: "120ms" } : {}),
    } as ViewStyle)}>
    {card.kind === "task" && <Label variant="small" mono muted lines={1}>{card.task.name}</Label>}
    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 6 }}>
      <View style={{ paddingTop: 3 }}><Glyph name={lane.icon} size={14} color={look.stage[lane.id]} /></View>
      <Label bold lines={2} variant={ui.platform !== "web" && !ui.compact ? "read" : "body"}>{data.title}</Label>
    </View>
    {card.kind === "backlog" ? card.draft.description && <Label muted variant="read" lines={2}>{card.draft.description}</Label>
      : <View style={{ gap: 4 }}>
        {card.task.repos.slice(0, 2).map((repo) => <Row key={repo.name} style={{ gap: 5, flexWrap: "nowrap" }}>
          <Glyph name="GitBranch" muted size={12} /><Label mono variant="small" muted lines={1}>{repo.name} → {repo.target_branch ?? t("repo.defaultBranch")}</Label>
        </Row>)}
        {card.task.repos.length > 2 && <Label muted variant="small">{t("repo.extraCount", { count: card.task.repos.length - 2 })}</Label>}
      </View>}
    {card.kind === "task" && card.task.cleanup_pending && <Label danger variant="small">{t("cleanup.pending")}</Label>}
    {failed && <Label danger variant="small">{t("action.retryHint")}</Label>}
    {ui.touch ? <Row style={{ minHeight: tokens.control.touch, flexWrap: "nowrap" }}>{status}{actions}</Row> : <>{status}{actions}</>}
  </Pressable>;
}
