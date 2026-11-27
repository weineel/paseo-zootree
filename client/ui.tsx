import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { createContext, useContext, type ReactNode } from "react";
import { Pressable, Text, TextInput, View } from "react-native";

export const Theme = createContext<PluginSurfaceProps["theme"] | null>(null);

export function useColors() {
  const theme = useContext(Theme);
  if (!theme) throw new Error("缺少 Zootree 界面主题。");
  return theme.colors;
}

export function Label({ children, muted, danger, size = 13, bold }: {
  children: ReactNode; muted?: boolean; danger?: boolean; size?: number; bold?: boolean;
}) {
  const c = useColors();
  return <Text style={{
    color: danger ? c.statusDanger : muted ? c.foregroundMuted : c.foreground,
    fontSize: size, lineHeight: size + 6, fontWeight: bold ? "600" : "400",
  }}>{children}</Text>;
}

export function Button({ label, onPress, primary, disabled, selected }: {
  label: string; onPress: () => void; primary?: boolean; disabled?: boolean; selected?: boolean;
}) {
  const c = useColors();
  return <Pressable accessibilityRole="button" accessibilityLabel={label}
    accessibilityState={{ disabled, selected }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => ({
      opacity: disabled ? 0.45 : pressed ? 0.8 : 1, borderRadius: 7, paddingHorizontal: 10,
      paddingVertical: 6, borderWidth: 1, borderColor: primary || selected ? c.accent : c.border,
      backgroundColor: primary ? c.accent : selected ? c.surface2 : c.surface1, alignSelf: "flex-start",
    })}>
    <Text style={{ color: primary ? c.accentForeground : c.foreground, fontSize: 13, lineHeight: 18, fontWeight: "500" }}>{label}</Text>
  </Pressable>;
}

export function Field({ label, value, onChange, multiline }: {
  label: string; value: string; onChange: (text: string) => void; multiline?: boolean;
}) {
  const c = useColors();
  return <View style={{ gap: 5 }}>
    <Label bold>{label}</Label>
    <TextInput accessibilityLabel={label} value={value} onChangeText={onChange} multiline={multiline}
      autoCapitalize="none" style={{
        color: c.foreground, backgroundColor: c.surface0, borderColor: c.border, borderWidth: 1,
        borderRadius: 8, fontSize: 14, padding: 9, minHeight: multiline ? 86 : 38, textAlignVertical: "top",
      }} />
  </View>;
}

export function Row({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 7 }}>{children}</View>;
}

export function Toggle({ label, value, onChange }: {
  label: string; value: boolean; onChange: (value: boolean) => void;
}) {
  const c = useColors();
  return <Pressable accessibilityRole="checkbox" accessibilityLabel={label}
    accessibilityState={{ checked: value }} onPress={() => onChange(!value)}
    style={{ flexDirection: "row", gap: 8, alignItems: "center", alignSelf: "flex-start", paddingVertical: 4 }}>
    <Text style={{ color: value ? c.accent : c.foregroundMuted, fontSize: 18, width: 21 }}>{value ? "☑" : "☐"}</Text>
    <Label>{label}</Label>
  </Pressable>;
}
