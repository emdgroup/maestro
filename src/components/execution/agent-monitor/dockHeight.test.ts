import { beforeEach, expect, it } from "vitest";
import { dockMaxHeight, readDockHeight, saveDockHeight } from "./dockHeight";

beforeEach(() => localStorage.clear());

it("grows by a row for each bot added since the height was set", () => {
  const set = { height: 160, bots: 3 };
  expect(dockMaxHeight(set, 3)).toBe("max(160px, min(160px, 50vh))");
  expect(dockMaxHeight(set, 5)).toBe("max(160px, min(256px, 50vh))");
  expect(dockMaxHeight(set, 1)).toBe("max(160px, min(160px, 50vh))");
});

it("keeps a height per project, and starts at four rows", () => {
  saveDockHeight(1, { height: 160, bots: 3 });
  expect(readDockHeight(1)).toEqual({ height: 160, bots: 3 });
  expect(readDockHeight(2)).toEqual({ height: 208, bots: 4 });
});
