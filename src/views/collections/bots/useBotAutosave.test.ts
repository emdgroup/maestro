import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot } from "@/types/bindings";
import { useBotAutosave, useBotDraft } from "./useBotAutosave";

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

describe("useBotDraft", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("follows a change made elsewhere and does not save the old bot over it", () => {
    const save = vi.fn();
    const { result, rerender } = renderHook(({ stored }) => useBotDraft(stored, save), {
      initialProps: { stored: bot },
    });
    act(() => vi.advanceTimersByTime(1000));

    rerender({ stored: { ...bot, title: "Release steward" } });
    expect(result.current[0].title).toBe("Release steward");
    act(() => vi.advanceTimersByTime(2000));
    expect(save).not.toHaveBeenCalled();
  });

  it("follows it too after a field the bot left out was filled in here and saved", () => {
    const save = vi.fn();
    const { result, rerender } = renderHook(({ stored }) => useBotDraft(stored, save), {
      initialProps: { stored: bot },
    });
    // The agent settings do this on their own: the mode goes last here, and before `purpose` in
    // what the server sends back, which leaves out a null.
    act(() => result.current[1]((prev) => ({ ...prev, permission_mode: "auto", model: null })));
    act(() => vi.advanceTimersByTime(1000));
    expect(save).toHaveBeenCalledOnce();

    const { purpose, ...rest } = bot;
    const saved = { ...rest, permission_mode: "auto", purpose } as Bot;
    rerender({ stored: saved });
    act(() => vi.advanceTimersByTime(1000));
    rerender({ stored: { ...saved, title: "Release steward" } });
    expect(result.current[0].title).toBe("Release steward");
    act(() => vi.advanceTimersByTime(2000));
    expect(save).toHaveBeenCalledOnce();
  });

  it("keeps what is typed here when the bot changes under it", () => {
    const save = vi.fn();
    const { result, rerender } = renderHook(({ stored }) => useBotDraft(stored, save), {
      initialProps: { stored: bot },
    });
    act(() => result.current[1]({ ...bot, purpose: "Triage" }));

    rerender({ stored: { ...bot, title: "Release steward" } });
    expect(result.current[0].purpose).toBe("Triage");
    act(() => vi.advanceTimersByTime(1000));
    expect(save).toHaveBeenCalledWith({ ...bot, purpose: "Triage" });
  });
});
