import type { Action, Board, BoardOperation, Outcome } from "../../shared/rpc.ts";
declare global {
  interface Window {
    fixtureInitialOperations?: BoardOperation[];
    fixture: {
      board: Board; actions: Action[]; navigations: string[];
      setPending(value: boolean): void; finishOperation(result: Outcome): void;
      setRequestDelay(value: number): void;
      setDraftDelay(value: number): void;
      setTheme(value: string): void; setScreen(value: "board" | "settings"): void; refresh(): void;
    };
  }
}
