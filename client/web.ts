import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import type { View } from "react-native";
import { tokens } from "./design-system.ts";

type Target = { closest?: (selector: string) => unknown };
export type KeyInput = { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; repeat: boolean;
  target: Target | null; defaultPrevented: boolean; preventDefault(): void; stopPropagation(): void };
type Document = { activeElement?: { focus?: () => void } | null; addEventListener(name: string, fn: (event: KeyInput) => void, capture?: boolean): void;
  removeEventListener(name: string, fn: (event: KeyInput) => void, capture?: boolean): void };
export const webDocument = () => (globalThis as unknown as { document?: Document }).document;

export function useBoardKeys(root: RefObject<View | null>, handle: (event: KeyInput) => boolean) {
  const current = useRef(handle); current.current = handle;
  useEffect(() => {
    const document = webDocument();
    const listener = (event: KeyInput) => {
      const element = root.current as unknown as { contains?: (target: unknown) => boolean } | null;
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || !element?.contains?.(event.target)) return;
      if (event.target?.closest?.("input,textarea,select,[contenteditable=true]")) return;
      if (event.key !== "Escape" && event.target?.closest?.("[data-zootree-control]")) return;
      if (current.current(event)) { event.preventDefault(); event.stopPropagation(); }
    };
    document?.addEventListener("keydown", listener, true);
    return () => document?.removeEventListener("keydown", listener, true);
  }, [root]);
}

export function focusView(view: View | null | undefined, scroll = false) {
  const node = view as unknown as { focus?: () => void; scrollIntoView?: (options: { block: string; inline: string }) => void } | null;
  node?.focus?.();
  if (scroll) node?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
}

type Rect = { left: number; top: number };
type MotionNode = { getBoundingClientRect?: () => Rect;
  animate?: (frames: { transform?: string; opacity?: number }[], options: { duration: number; easing: string }) => { cancel(): void } };

/** Keep web card movement at the DOM boundary; native paging uses native scrolling. */
export function useLayoutMotion(cards: RefObject<Map<string, View>>, signature: string, layout: string, reduced: boolean) {
  const previous = useRef(new Map<string, Rect>()), last = useRef<string | null>(null);
  const running = useRef<{ cancel(): void }[]>([]);
  const capture = useCallback(() => {
    const next = new Map<string, Rect>();
    for (const [key, view] of cards.current) {
      const node = view as unknown as MotionNode, rect = node.getBoundingClientRect?.();
      if (rect) next.set(key, { left: rect.left, top: rect.top });
    }
    previous.current = next;
  }, [cards]);
  useLayoutEffect(() => {
    for (const animation of running.current) animation.cancel();
    running.current = [];
    if (!reduced && last.current !== null && last.current !== signature) {
      for (const [key, view] of cards.current) {
        const node = view as unknown as MotionNode, rect = node.getBoundingClientRect?.(), old = previous.current.get(key);
        if (!rect || !node.animate) continue;
        const dx = old ? old.left - rect.left : 0, dy = old ? old.top - rect.top : 10;
        if (old && Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
        running.current.push(node.animate([{ transform: `translate(${dx}px, ${dy}px)`, opacity: old ? 1 : 0 }, { transform: "translate(0px, 0px)", opacity: 1 }],
          { duration: old && Math.abs(dx) > 1 ? tokens.motion.crossLane : old ? tokens.motion.reorder : tokens.motion.enter, easing: "cubic-bezier(.2,0,0,1)" }));
      }
    }
    last.current = signature; capture();
  }, [signature, layout, reduced, capture]);
  useEffect(() => () => { for (const animation of running.current) animation.cancel(); }, []);
  return capture;
}
