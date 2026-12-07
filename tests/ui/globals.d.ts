import type { Action, Board, BoardOperation, Outcome } from "../../shared/rpc.ts";
import type { branchFixture, deleteFixture, launchFixture, repoFixture, queryFixture } from "./store.ts";
declare global {
  interface Window {
    fixtureFiltering?: boolean;
    fixtureInitialOperations?: BoardOperation[];
    fixture: {
      setLocale(value: string): void;
      queryFixture: typeof queryFixture; setHost(value: string): void;
      board: Board; actions: Action[]; navigations: string[];
      launchFixture: typeof launchFixture;
      branchFixture: typeof branchFixture;
      repoFixture: typeof repoFixture;
      deleteFixture: typeof deleteFixture;
      setPending(value: boolean): void; finishOperation(result: Outcome): void;
      setRequestDelay(value: number): void;
      setDraftDelay(value: number): void;
      setTheme(value: string): void; setScreen(value: "board" | "settings"): void; refresh(): void;
    };
  }
}
