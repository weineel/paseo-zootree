import { useLocale } from "./i18n.ts";
import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { AccessibilityInfo, KeyboardAvoidingView, Modal as NativeModal, Pressable, SafeAreaView, Text, View, useWindowDimensions, type GestureResponderEvent, type TextStyle, type ViewStyle } from "react-native";
import { palette, tokens } from "./design-system.ts";
import { focusView, webDocument, type KeyInput } from "./web.ts";

export const Theme = createContext<PluginSurfaceProps["theme"] | null>(null);
type Media = { matches: boolean; addEventListener?: (name: string, fn: () => void) => void; removeEventListener?: (name: string, fn: () => void) => void };
type Web = { matchMedia?: (query: string) => Media };
export const browserWindow = () => (globalThis as { window?: Web }).window;
type Tip = { label: string; x: number; y: number };
const Ui = createContext({
  compact: false, platform: "web" as "ios" | "android" | "web", touch: false, hover: true,
  scale: 1, reducedMotion: false, height: 800, locale: "en", direction: "ltr" as "ltr" | "rtl",
  showHint: (_ref: RefObject<View | null>, _label: string) => {}, hideHint: () => {},
});

export function Surface({ theme, layout, children, fill = true }: Pick<PluginSurfaceProps, "theme" | "layout"> & { children: ReactNode; fill?: boolean }) {
  const { locale, rtl } = useLocale();
  const direction: "ltr" | "rtl" = rtl ? "rtl" : "ltr";
  const root = useRef<View>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const [input, setInput] = useState({ hover: layout.platform === "web", touch: layout.platform !== "web" });
  const [reducedMotion, setReducedMotion] = useState(false);
  const { height } = useWindowDimensions();
  useEffect(() => {
    const fine = browserWindow()?.matchMedia?.("(hover: hover) and (pointer: fine)");
    const coarse = browserWindow()?.matchMedia?.("(pointer: coarse)");
    const change = () => setInput({ hover: !!fine?.matches, touch: layout.platform !== "web" || !!coarse?.matches || !fine?.matches });
    if (layout.platform === "web") change();
    fine?.addEventListener?.("change", change); coarse?.addEventListener?.("change", change);
    return () => { fine?.removeEventListener?.("change", change); coarse?.removeEventListener?.("change", change); };
  }, [layout.platform]);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => { if (alive) setReducedMotion(value); });
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReducedMotion);
    return () => { alive = false; subscription.remove(); };
  }, []);
  const hideHint = useCallback(() => setTip(null), []);
  useEffect(hideHint, [locale, hideHint]);
  const showHint = useCallback((anchor: RefObject<View | null>, label: string) => {
    root.current?.measureInWindow((rx, ry, width, screenHeight) => {
      anchor.current?.measureInWindow((x, y, w, h) => {
        setTip({ label, x: Math.max(6, Math.min(width - 240, x - rx + w / 2 - 100)), y: y - ry + h + 30 < screenHeight ? y - ry + h + 4 : Math.max(6, y - ry - 32) });
      });
    });
  }, []);
  const value = useMemo(() => ({ ...layout, ...input, touch: layout.compact || input.touch, scale: layout.platform === "web" ? 1 : 15 / 14, reducedMotion, height, showHint, hideHint, locale, direction }),
    [layout.compact, layout.platform, input, reducedMotion, height, showHint, hideHint, locale, direction]);
  const p = palette(theme.colors);
  return <Theme.Provider value={theme}><Ui.Provider value={value}>
    <View ref={root} {...(layout.platform === "web" ? { dir: direction, lang: locale } : {})}
      style={{ direction, flex: fill ? 1 : undefined, minHeight: 0, position: "relative" }}
      onStartShouldSetResponderCapture={() => { hideHint(); return false; }}>
      {children}
      {tip && <View pointerEvents="none" style={{ position: "absolute", left: tip.x, top: tip.y, zIndex: 1000, maxWidth: 234,
        paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, borderWidth: .5, borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface0, shadowColor: "#000", shadowOpacity: p.dark ? .4 : .12, shadowRadius: 8, shadowOffset: { width: 0, height: 2 } }}>
        <Text style={{ color: theme.colors.foreground, fontSize: 12, lineHeight: 16 }}>{tip.label}</Text>
      </View>}
    </View>
  </Ui.Provider></Theme.Provider>;
}

export function useUi() { return useContext(Ui); }
/** Compact host modals use a separate root; carry plugin-owned contexts across it. */
export function useModalScope() {
  return { theme: useContext(Theme), ui: useUi(), cache: useQueryClient() };
}
export function ModalScope({ value, children, fill = true }: { value: ReturnType<typeof useModalScope>; children: ReactNode; fill?: boolean }) {
  const { direction, locale, platform } = value.ui;
  return <Theme.Provider value={value.theme}><Ui.Provider value={value.ui}>
    <QueryClientProvider client={value.cache}>
      <View {...(platform === "web" ? { dir: direction, lang: locale } : {})}
        style={{ direction, flex: fill ? 1 : undefined, minHeight: 0 }}>{children}</View>
    </QueryClientProvider>
  </Ui.Provider></Theme.Provider>;
}
export function useModalDismiss(active: boolean, dismiss: () => void) {
  const latest = useRef(dismiss); latest.current = dismiss;
  useEffect(() => {
    if (!active) return;
    const key = (event: KeyInput) => {
      if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); latest.current(); }
    };
    const document = webDocument(); document?.addEventListener("keydown", key, true);
    return () => document?.removeEventListener("keydown", key, true);
  }, [active]);
}

/** SDK 0.17.5 fixes compact sheets at 65%/90%; forms need one stable, full-height tree. */
export function FormModal({ title, open, onRequestClose, dismissOnBackdrop = true, size = "form", children }: {
  title: string; open: boolean; onRequestClose: () => void; dismissOnBackdrop?: boolean;
  size?: "form" | "confirmation"; children: ReactNode;
}) {
  const { t } = useLocale();
  const c = useColors(), ui = useUi();
  const confirmation = size === "confirmation";
  useEffect(() => {
    if (!open) return;
    // BoardContent handles Escape on keydown; RNW's keyup must not dismiss it twice.
    const key = (event: KeyInput) => { if (event.key === "Escape") event.stopPropagation(); };
    const document = webDocument(); document?.addEventListener("keyup", key, true);
    return () => document?.removeEventListener("keyup", key, true);
  }, [open]);
  return <NativeModal visible={open} transparent animationType="none" accessibilityLabel={title} onRequestClose={onRequestClose}>
    <KeyboardAvoidingView enabled={ui.platform !== "web"} behavior={ui.platform === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
      <View {...(ui.platform === "web" ? { dir: ui.direction, lang: ui.locale } : {})}
        style={{ direction: ui.direction, flex: 1, padding: confirmation ? tokens.confirmation.inset : ui.compact ? 0 : 20, alignItems: "center", justifyContent: "center" }}>
        <Pressable testID="zootree-form-backdrop" tabIndex={-1} accessible={false} onPress={() => { if (dismissOnBackdrop) onRequestClose(); }}
          style={{ position: "absolute", inset: 0, backgroundColor: "rgba(0,0,0,.35)" }} />
        <SafeAreaView testID="zootree-form-panel" style={{ width: "100%",
          maxWidth: confirmation ? tokens.confirmation.width : ui.compact ? undefined : tokens.control.maxFormWidth,
          height: confirmation ? undefined : ui.compact ? "100%" : "85%",
          maxHeight: confirmation ? ui.height * tokens.confirmation.maxHeightRatio : undefined,
          minHeight: 0, borderRadius: confirmation || !ui.compact ? tokens.radius.detail : 0, backgroundColor: c.surface0, overflow: "hidden" }}>
          <Row style={{ padding: 12, borderBottomWidth: .5, borderColor: c.border, flexWrap: "nowrap", justifyContent: "space-between" }}>
            <Label bold variant="lg" lines={2}>{title}</Label><Button label={t("common.close")} icon="X" iconOnly kind="plain" onPress={onRequestClose} />
          </Row>
          <View style={{ flex: confirmation ? undefined : 1, flexShrink: 1, minHeight: 0 }}>{children}</View>
        </SafeAreaView>
      </View>
    </KeyboardAvoidingView>
  </NativeModal>;
}
export function TypographyScale({ factor, children }: { factor: number; children: ReactNode }) {
  const ui = useUi();
  const value = useMemo(() => ({ ...ui, scale: ui.scale * factor }), [ui, factor]);
  return <Ui.Provider value={value}>{children}</Ui.Provider>;
}
export function useColors() {
  const theme = useContext(Theme);
  if (!theme) throw new Error("Missing Zootree surface theme.");
  return theme.colors;
}
export function usePalette() { return palette(useColors()); }

export function Label({ children, muted, danger, size, bold, mono, variant = "body", lines, selectable, style }: {
  children: ReactNode; muted?: boolean; danger?: boolean; size?: number; bold?: boolean; mono?: boolean;
  variant?: keyof typeof tokens.type; lines?: number; selectable?: boolean; style?: TextStyle;
}) {
  const c = useColors();
  const { scale, platform, locale, direction } = useUi();
  const [font, line] = tokens.type[variant];
  return <Text accessibilityLanguage={locale} {...(platform === "web" && mono ? { dir: "auto" } : {})} numberOfLines={lines} selectable={selectable} style={{
    color: danger ? c.statusDanger : muted ? c.foregroundMuted : c.foreground,
    fontSize: Math.round((size ?? font) * scale), lineHeight: Math.round((size ? size + 6 : line) * scale),
    fontWeight: bold ? "600" : "400", flexShrink: 1,
    ...(mono ? { fontFamily: platform === "ios" ? "Menlo" : platform === "android" ? "monospace" : "ui-monospace, SFMono-Regular, Menlo, monospace" }
      : direction === "rtl" && platform === "ios" ? { writingDirection: "rtl" } : {}),
    ...style,
  }}>{children}</Text>;
}

export function Glyph({ name, muted, color, size = 16 }: { name: string; muted?: boolean; color?: string; size?: number }) {
  const c = useColors();
  return <Icon name={name} size={size} color={color ?? (muted ? c.foregroundMuted : c.foreground)} />;
}

export function Button({ label, onPress, primary, disabled, selected, icon, iconOnly, danger, small, kind, style, testID, elementRef }: {
  label: string; onPress: (event?: GestureResponderEvent) => void; primary?: boolean; disabled?: boolean; selected?: boolean;
  icon?: string; iconOnly?: boolean; danger?: boolean; small?: boolean; kind?: "plain" | "outline"; style?: ViewStyle; testID?: string; elementRef?: RefObject<View | null>;
}) {
  const c = useColors(), look = usePalette(), ui = useUi();
  const [hovered, setHovered] = useState(false), [focused, setFocused] = useState(false);
  const ref = useRef<View>(null), timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearHint = () => { if (timer.current) clearTimeout(timer.current); ui.hideHint(); };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const color = danger ? c.statusDanger : primary ? c.accentForeground : selected || kind === "outline" ? c.accent : c.foreground;
  const base = primary ? c.accent : selected ? look.selected : "transparent";
  const height = Math.round((ui.touch ? tokens.control.touch : small ? tokens.control.small : tokens.control.pointer) * Math.max(1, ui.scale));
  return <Pressable {...(ui.platform === "web" ? { dataSet: { zootreeControl: true } } : {})}
    ref={(node) => { ref.current = node; if (elementRef) elementRef.current = node; }} testID={testID} focusable={!disabled} accessibilityRole="button" accessibilityLabel={label}
    accessibilityState={{ disabled: !!disabled, selected: !!selected }} aria-disabled={!!disabled} aria-pressed={selected} disabled={disabled} onPress={onPress}
    onPressIn={() => { setFocused(false); clearHint(); }} onFocus={() => setFocused(true)} onBlur={() => { setFocused(false); clearHint(); }}
    onHoverIn={() => { setHovered(true); if (ui.hover && iconOnly && !disabled) timer.current = setTimeout(() => ui.showHint(ref, label), tokens.motion.hint); }}
    onHoverOut={() => { setHovered(false); clearHint(); }}
    style={({ pressed }) => ({
      minHeight: height, minWidth: iconOnly ? height : undefined, paddingHorizontal: iconOnly ? 0 : small ? 10 : 12,
      paddingVertical: ui.touch ? 7 : 4, borderRadius: iconOnly ? height / 2 : tokens.radius.control,
      borderWidth: kind === "plain" ? 0 : .5,
      borderColor: selected || kind === "outline" ? c.accent : danger ? c.statusDanger : c.border,
      backgroundColor: pressed ? primary ? c.accent : look.press : hovered && !disabled ? primary ? c.accent : look.hover : base,
      opacity: disabled ? .5 : pressed && primary ? .85 : 1,
      flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, flexShrink: 0, maxWidth: "100%",
      ...(ui.platform === "web" ? { cursor: disabled ? "default" : "pointer", outlineStyle: focused ? "solid" : "none", outlineColor: c.foregroundMuted, outlineWidth: 1, outlineOffset: 2 } : {}),
      ...style,
    } as ViewStyle)}>
    {icon && <Glyph name={icon} color={color} size={ui.touch ? tokens.control.iconTouch : small ? tokens.control.iconSmall : tokens.control.icon} />}
    {!iconOnly && <Label bold variant="small" style={{ color }}>{label}</Label>}
  </Pressable>;
}

export function Field({ label, value, onChange, multiline, autoFocus, hint, error }: {
  label: string; value: string; onChange: (text: string) => void; multiline?: boolean; autoFocus?: boolean; hint?: string; error?: string;
}) {
  const c = useColors(), ui = useUi();
  const [focus, setFocus] = useState(false);
  return <View style={{ gap: 6 }}>
    <Label bold>{label}</Label>
    <TextInput accessibilityLabel={label} value={value} onChangeText={onChange} multiline={multiline} autoFocus={autoFocus}
      autoCapitalize="none" autoCorrect={false} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
      style={{ color: c.foreground, backgroundColor: c.surface0, borderColor: error ? c.statusDanger : focus ? c.accent : c.border,
        borderWidth: 1, borderRadius: tokens.radius.field, fontSize: Math.round(tokens.type.body[0] * ui.scale), lineHeight: Math.round(tokens.type.body[1] * ui.scale),
        paddingHorizontal: tokens.space.md, paddingVertical: 10, minHeight: multiline ? 112 : tokens.control.field,
        textAlign: ui.direction === "rtl" ? "right" : undefined, textAlignVertical: "top" }} />
    {(error || hint) && <Label variant="small" muted={!error} danger={!!error}>{error ?? hint}</Label>}
  </View>;
}

export function Row({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8, ...style }}>{children}</View>;
}

export function Toggle({ label, value, onChange, hint, elementRef, disabled }: {
  label: string; value: boolean; onChange: (value: boolean) => void; hint?: string; elementRef?: RefObject<View | null>; disabled?: boolean;
}) {
  const c = useColors(), ui = useUi(), look = usePalette();
  return <Pressable ref={elementRef} focusable={!disabled} disabled={disabled} accessibilityRole="checkbox" accessibilityLabel={label}
    accessibilityState={{ checked: value, disabled: !!disabled }} aria-checked={value} aria-disabled={!!disabled}
    onPress={() => onChange(!value)} style={({ pressed }) => ({ flexDirection: "row", gap: 10, alignItems: "center",
      minHeight: ui.touch ? 44 : 36, paddingVertical: 6, paddingHorizontal: 4, borderRadius: 6,
      opacity: disabled ? .5 : 1, backgroundColor: pressed ? look.press : "transparent" })}>
    <Glyph name={value ? "SquareCheck" : "Square"} color={value ? c.accent : c.foregroundMuted} size={20} />
    <View style={{ flex: 1, gap: 2 }}><Label>{label}</Label>{hint && <Label muted variant="small">{hint}</Label>}</View>
  </Pressable>;
}

export function Note({ children, danger, icon = "Info" }: { children: ReactNode; danger?: boolean; icon?: string }) {
  const c = useColors(), look = usePalette();
  return <View accessibilityRole={danger ? "alert" : undefined} style={{ flexDirection: "row", alignItems: "flex-start", gap: 8,
    padding: 12, borderRadius: 8, backgroundColor: danger ? look.failed : look.pill, borderWidth: .5, borderColor: danger ? look.failedBorder : c.border }}>
    <Glyph name={danger ? "CircleAlert" : icon} color={danger ? c.statusDanger : c.foregroundMuted} />
    <View style={{ flex: 1 }}><Label variant="read" danger={danger}>{children}</Label></View>
  </View>;
}

/** The host owns safe-area/keyboard clearance; only the body scrolls. */
export function FormFrame({ children, footer, fitContent = false }: { children: ReactNode; footer?: ReactNode; fitContent?: boolean }) {
  const c = useColors(), ui = useUi();
  return <View style={{ flex: fitContent ? undefined : 1, flexShrink: 1, minHeight: 0 }}>
    <ScrollView style={{ flexGrow: fitContent ? 0 : 1, flexShrink: 1, minHeight: 0 }} keyboardShouldPersistTaps="handled" onScroll={ui.hideHint}
      contentContainerStyle={{ padding: ui.compact ? 12 : 20, gap: 16 }}>
      {children}
    </ScrollView>
    {footer && <View style={{ paddingHorizontal: ui.compact ? 12 : 20, paddingVertical: 12, borderTopWidth: .5, borderColor: c.border, backgroundColor: c.surface0 }}>
      <Row style={{ justifyContent: "flex-end" }}>{footer}</Row>
    </View>}
  </View>;
}

export function useInitialFocus(ready = true) {
  const target = useRef<View>(null);
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => focusView(target.current), 0);
    return () => clearTimeout(timer);
  }, [ready]);
  return target;
}
