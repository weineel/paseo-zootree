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
  const ui = useUi(), c = useColors(), look = usePalette();
  const [hover, setHover] = useState(false), [focus, setFocus] = useState(false);
  const lastClick = useRef(0);
  const data = card.kind === "task" ? card.task : card.draft;
  const lane = lanes.find((lane) => lane.id === (card.kind === "task" ? card.task.status : "backlog"))!;
  const primary = primaryAction(card), spacing = ui.compact ? tokens.card.compact : tokens.card.pointer;
  const failed = card.kind === "task" && !!card.task.followUp;
  const showActions = ui.touch || ui.compact || hover || focus || keyboardFocus;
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
    accessibilityLabel={`查看 ${data.title} 的详情`} accessibilityState={{ selected: current }} aria-current={current ? true : undefined}
    onPress={activate} onLongPress={(event) => onMenu({ x: event.nativeEvent.pageX, y: event.nativeEvent.pageY })}
    delayLongPress={tokens.motion.longPress} onFocus={() => { setFocus(true); onFocus(); }} onBlur={() => setFocus(false)}
    onHoverIn={() => { if (ui.platform !== "web") setHover(true); }} onHoverOut={() => { if (ui.platform !== "web") setHover(false); }}
    style={({ pressed }) => ({
      paddingHorizontal: spacing.horizontal, paddingTop: spacing.top, paddingBottom: spacing.bottom, gap: spacing.gap,
      borderRadius: tokens.radius.card, borderWidth: .5,
      borderColor: highlighted || current ? look.selectedBorder : failed ? look.failedBorder : c.border,
      backgroundColor: highlighted || pressed ? look.highlight : current ? look.selected : failed ? look.failed : look.card,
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
          <Glyph name="GitBranch" muted size={12} /><Label mono variant="small" muted lines={1}>{repo.name} → {repo.target_branch ?? "默认分支"}</Label>
        </Row>)}
        {card.task.repos.length > 2 && <Label muted variant="small">+{card.task.repos.length - 2} 个仓库</Label>}
      </View>}
    {failed && <Label danger variant="small">Paseo 步骤未完成，需要重试</Label>}
    <Row style={{ minHeight: ui.touch ? 44 : 28, justifyContent: "space-between", flexWrap: "nowrap" }}>
      <Label variant="small" muted>{busy ? "处理中…" : card.kind === "backlog" ? "草稿" : lane.title}</Label>
      <View style={{ flexDirection: "row", gap: 4, alignItems: "center", opacity: showActions ? 1 : 0 }} pointerEvents={showActions ? "auto" : "none"}>
        <Button label="更多操作" icon="Ellipsis" iconOnly kind="plain" small disabled={busy}
          onPress={(event) => { event?.stopPropagation(); onMenu(event ? { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY } : undefined); }} />
        <Button label={primary.label} icon={primary.icon} small kind="outline" disabled={busy || (primary.kind === "open" && card.kind === "task" && !canOpen(card.task))}
          onPress={(event) => { event?.stopPropagation(); onAction(primary.kind); }} />
      </View>
    </Row>
  </Pressable>;
}
