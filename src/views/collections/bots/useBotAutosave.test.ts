import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot } from "@/types/bindings";
import { useBotAutosave } from "./useBotAutosave";

const bot = {
  id: "b1",
  name: "Scout",
  title: "CI watcher",
  purpose: "Watch CI",
  agent_id: "claude",
} as Bot;

describe("useBotAutosave", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("saves once the draft holds still, trimmed, and not when nothing changed", () => {
    const save = vi.fn();
    const { rerender } = renderHook(({ draft }) => useBotAutosave(draft, bot, save), {
      initialProps: { draft: bot },
    });
    act(() => vi.advanceTimersByTime(1000));
    expect(save).not.toHaveBeenCalled();

    rerender({ draft: { ...bot, purpose: "Watch CI " } });
    act(() => vi.advanceTimersByTime(1000));
    expect(save).not.toHaveBeenCalled();

    rerender({ draft: { ...bot, purpose: "Watch CI on main " } });
    act(() => vi.advanceTimersByTime(300));
    expect(save).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(400));
    expect(save).toHaveBeenCalledExactlyOnceWith({ ...bot, purpose: "Watch CI on main" });
  });

  it("never saves a bot without a title", () => {
    const save = vi.fn();
    renderHook(() => useBotAutosave({ ...bot, title: "  " }, bot, save));
    act(() => vi.advanceTimersByTime(1000));
    expect(save).not.toHaveBeenCalled();
  });

  it("saves a waiting change on unmount, and never a bot without an agent", () => {
    const save = vi.fn();
    const { rerender, unmount } = renderHook(({ draft }) => useBotAutosave(draft, bot, save), {
      initialProps: { draft: { ...bot, agent_id: "" } },
    });
    act(() => vi.advanceTimersByTime(1000));
    expect(save).not.toHaveBeenCalled();

    rerender({ draft: { ...bot, purpose: "Triage" } });
    unmount();
    expect(save).toHaveBeenCalledExactlyOnceWith({ ...bot, purpose: "Triage" });
  });
});
