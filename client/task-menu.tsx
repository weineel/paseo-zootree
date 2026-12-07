import { useLocale } from "./i18n.ts";
import { isArchived } from "../shared/rpc.ts";
import { Modal } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Pressable, View, type ViewStyle } from "react-native";
import { canOpen, cardDeleteAction, primaryAction, type Card } from "./layout-model.ts";
import type { CardAction } from "./board-view.tsx";
import { tokens } from "./design-system.ts";
import { Glyph, Label, ModalScope, useColors, useModalDismiss, useModalScope, usePalette, useUi } from "./ui.tsx";
import { focusView, useBoardKeys } from "./web.ts";

export function TaskMenu({ card, point, busy, onClose, onSelect, onAction }: {
  card: Card; point: { x: number; y: number }; busy: boolean; onClose: () => void;
  onSelect: () => void; onAction: (kind: CardAction) => void;
}) {
  const { t } = useLocale();
  const ui = useUi(), c = useColors(), look = usePalette();
  const scope = useModalScope();
  useModalDismiss(ui.compact, onClose);
  const root = useRef<View>(null), refs = useRef(new Map<number, View>()), [focus, setFocus] = useState(0);
  const items: { label: string; icon: string; run: () => void; danger?: boolean; disabled?: boolean }[] = [
    { label: t("detail.view"), icon: "PanelRight", run: onSelect },
  ];
  const add = (kind: CardAction, label: string, icon: string, danger = false) => items.push({ label, icon, danger, disabled: busy, run: () => onAction(kind) });
  if (card.kind === "backlog") { add("edit", t("action.edit"), "Pencil"); add("create", t("action.toTodo"), "ArrowRight"); }
  else {
    const task = card.task;
    if (canOpen(task)) add("open", t("action.open"), "ArrowUpRight");
    if (task.followUp) { const retry = primaryAction(card); add("retry", t(retry.labelKey), retry.icon); }
    if (task.status === "pending") add("start", t("action.start"), "Play");
    if (task.status === "in_progress") add("done", t("action.finish"), "CircleCheck");
    if (isArchived(task)) add("reopen", t("action.reopen"), "RotateCcw");
    else add("cancel", t("action.cancelTask"), "CircleSlash", true);
  }
  const deletion = cardDeleteAction(card);
  if (deletion) add(deletion.kind, t(deletion.labelKey), deletion.icon, deletion.danger);
  useEffect(() => { const timer = setTimeout(() => focusView(refs.current.get(0)), 0); return () => clearTimeout(timer); }, []);
  useBoardKeys(root, (event) => {
    if (event.key === "Escape") { onClose(); return true; }
    if (event.key === "Enter" || event.key === " ") { if (!items[focus].disabled) items[focus].run(); return true; }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const direction = event.key === "ArrowDown" ? 1 : -1;
      let next = focus;
      for (let i = 0; i < items.length; i++) { next = (next + direction + items.length) % items.length; if (!items[next].disabled) break; }
      setFocus(next); focusView(refs.current.get(next)); return true;
    }
    return false;
  });
  const content = <View ref={root} accessibilityRole="menu" accessibilityLabel={t("action.menu")} style={{ padding: 6, gap: 2 }}>
    {items.map((item, index) => <Pressable key={item.label} ref={(node) => { if (node) refs.current.set(index, node); else refs.current.delete(index); }}
      accessibilityRole="menuitem" accessibilityLabel={item.label} aria-disabled={item.disabled} disabled={item.disabled}
      onPress={item.run} onFocus={() => setFocus(index)} onHoverIn={() => setFocus(index)}
      style={({ pressed }) => ({ minHeight: ui.touch ? 44 : 32, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10,
        borderRadius: 6, opacity: item.disabled ? .5 : 1, backgroundColor: pressed ? look.press : focus === index ? look.hover : "transparent",
        ...(ui.platform === "web" ? { cursor: item.disabled ? "default" : "pointer", outlineStyle: "none" } : {}),
      } as ViewStyle)}>
      <Glyph name={item.icon} size={16} color={item.danger ? c.statusDanger : c.foregroundMuted} />
      <Label danger={item.danger}>{item.label}</Label>
    </Pressable>)}
  </View>;
  if (ui.compact) return <Modal title={t("action.menu")} open onOpenChange={(open) => { if (!open) onClose(); }}><Modal.Content contentContainerStyle={{ padding: 6, gap: 0 }}><ModalScope value={scope} fill={false}>{content}</ModalScope></Modal.Content></Modal>;
  return <View style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, zIndex: 100 }}>
    <Pressable accessibilityLabel={t("action.closeMenu")} onPress={onClose} style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0 }} />
    <View style={{ position: "absolute", top: point.y, left: point.x, width: 250, backgroundColor: c.surface0,
      borderColor: c.border, borderWidth: .5, borderRadius: tokens.radius.menu, shadowColor: "#000", shadowOpacity: look.dark ? .45 : .12,
      shadowRadius: 16, shadowOffset: { width: 0, height: 4 } }}>{content}</View>
  </View>;
}
