import { createPortal } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { useEffect, useRef, type ReactNode } from "react";
import { ScrollView, TextInput } from "react-native";
import type { SidebarRowProps } from "@getpaseo/plugin/client/ui";
import { PluginTranslationProvider, usePluginTranslationRuntime } from "../../node_modules/@getpaseo/plugin/dist/client/translations.js";
export { ScrollView, TextInput };

export function SidebarRow({ label, icon, active, onPress }: SidebarRowProps) {
  return <button type="button" onClick={onPress} aria-current={active ? "page" : undefined}
    style={{ color: active ? "var(--fixture-accent)" : "var(--fixture-text)", display: "flex", alignItems: "center", gap: 8 }}>
    {typeof icon === "object" && "svg" in icon && <span data-testid="sidebar-icon" aria-hidden="true"
      style={{ display: "inline-flex", width: 20, height: 20 }} dangerouslySetInnerHTML={{ __html: icon.svg }} />}
    {label}
  </button>;
}

export function Icon({ name, size = 16, color = "currentColor" }: { name: string; size?: number; color?: string }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.5" aria-hidden="true">
    {name === "Ellipsis" ? <path d="M5 12h.1M12 12h.1M19 12h.1" strokeWidth="3" strokeLinecap="round" />
      : name === "Plus" ? <path d="M12 4v16M4 12h16" />
        : name === "X" ? <path d="m6 6 12 12M18 6 6 18" />
          : name === "ArrowUpRight" ? <path d="M6 18 18 6M6 6h12v12" />
            : name === "ChevronLeft" ? <path d="m15 5-7 7 7 7" />
              : name === "ChevronRight" ? <path d="m9 5 7 7-7 7" />
                : name === "CircleCheck" ? <><circle cx="12" cy="12" r="8" /><path d="m8 12 3 3 5-6" /></>
                  : <><rect x="4" y="4" width="16" height="16" rx="4" /><path d="M9 8v8M15 8v8" /></>}
  </svg>;
}
type ModalProps = { title: string; open: boolean; onOpenChange: (open: boolean) => void; children: ReactNode };
// Compact host overlays render in another root, so plugin contexts must be bridged.
function DetachedOverlay({ children }: { children: ReactNode }) {
  const translations = usePluginTranslationRuntime();
  const root = useRef<Root | null>(null);
  useEffect(() => {
    const container = document.createElement("div"); document.body.append(container);
    const mounted = createRoot(container); root.current = mounted;
    return () => { root.current = null; queueMicrotask(() => { mounted.unmount(); container.remove(); }); };
  }, []);
  useEffect(() => { root.current?.render(<PluginTranslationProvider runtime={translations}>{children}</PluginTranslationProvider>); }, [children, translations]);
  return null;
}
export function Modal({ title, open, onOpenChange, children }: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const key = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); onOpenChange(false); } };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [open, onOpenChange]);
  if (!open) return null;
  const compact = window.innerWidth < 600;
  const content = <div data-testid="modal-backdrop" style={{ position: "fixed", inset: 0, zIndex: 100, background: "#0004", display: "flex", alignItems: "center", justifyContent: "center" }} onClick={() => onOpenChange(false)}>
    <section role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()} style={{ background: "var(--fixture-surface, white)", color: "var(--fixture-text, #222)", display: "flex", flexDirection: "column", width: compact ? "100%" : "min(740px, calc(100% - 40px))", height: compact ? "100%" : "min(720px, calc(100% - 64px))", borderRadius: compact ? 0 : 12, boxShadow: "0 8px 40px #0003", overflow: "hidden" }}>
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: 16, borderBottom: "1px solid #8883", flexShrink: 0 }}><strong>{title}</strong><button aria-label="关闭" onClick={() => onOpenChange(false)} style={{ font: "inherit", background: "transparent", color: "inherit", border: 0, minWidth: 32, minHeight: 32 }}>×</button></header>
      {children}
    </section>
  </div>;
  return compact ? <DetachedOverlay>{content}</DetachedOverlay> : createPortal(content, document.body);
}
Modal.Content = function Content({ children, style, contentContainerStyle }: { children: ReactNode; style?: object; contentContainerStyle?: object; scrollable?: boolean }) {
  return <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0, padding: 16, gap: 16, ...style, ...contentContainerStyle }}>{children}</div>;
};
export const SettingsSection = ({ title, children }: { title: string; children: ReactNode }) => <section><h3>{title}</h3>{children}</section>;
export const SettingsCard = ({ children, testID }: { children: ReactNode; testID?: string }) => <div data-testid={testID} style={{ border: "1px solid #8884", borderRadius: 8 }}>{children}</div>;
export const SettingsSelect = ({ label, value, options, onValueChange, disabled }: { label: string; value: string; options: { value: string; label: string }[]; onValueChange: (value: string) => void; disabled?: boolean }) => <label>{label}<select aria-label={label} value={value} disabled={disabled} onChange={(event) => onValueChange(event.target.value)}>{options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>;
export const SettingsAction = ({ label, hint, actionLabel, onPress, disabled }: { label: string; hint?: string; actionLabel: string; onPress: () => void; disabled?: boolean }) => <div style={{ padding: 8 }}><span>{label}</span>{hint && <small style={{ display: "block" }}>{hint}</small>}<button onClick={onPress} disabled={disabled}>{actionLabel}</button></div>;
