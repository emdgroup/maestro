import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { CanvasHtml } from "@/components/execution/activity/canvas/CanvasHtml";
import { ThemeProvider, useTheme, type ThemeContextValue } from "./ThemeProvider";
import type { AppSettings } from "@/types/bindings";

const stored = vi.hoisted(() => ({ current: null as boolean | null }));
const detected = vi.hoisted(() => ({ current: false }));
const save = vi.hoisted(() => vi.fn(() => Promise.resolve()));

vi.mock("@/lib/rendering", () => ({
  reduceMotionDefault: () => detected.current,
}));

vi.mock("@/services/settings.service", () => ({
  useSettings: () => ({
    data: {
      theme_preference: "light",
      updated_at: "2026-01-01T00:00:00Z",
      reduce_motion: stored.current,
    } satisfies AppSettings,
  }),
  useSaveSettings: () => ({ mutateAsync: save }),
}));

vi.mock("@/services/project.service", () => ({
  useProjectSettings: () => ({ data: undefined, isSuccess: false }),
  useSetProjectAccentColor: () => ({ mutateAsync: vi.fn() }),
}));

vi.mock("@/store/projectStore", () => ({ useSelectedProject: () => null }));

vi.mock("@/lib/tauri-utils", () => ({
  api: { getSystemAccentColor: () => Promise.resolve([0, 0, 255]) },
}));

vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({ setZoom: () => Promise.resolve() }),
}));

/** Whether the root class every reduce-motion CSS rule hangs off is set. */
function reduceMotionApplied(): boolean {
  return document.documentElement.classList.contains("reduce-motion");
}

describe("ThemeProvider — reduce motion", () => {
  beforeEach(() => {
    stored.current = null;
    detected.current = false;
    save.mockClear();
    document.documentElement.classList.remove("reduce-motion");
  });

  it("follows the machine when nothing is stored", async () => {
    detected.current = true;
    render(
      <ThemeProvider>
        <div />
      </ThemeProvider>,
    );
    await waitFor(() => expect(reduceMotionApplied()).toBe(true));
  });

  it("leaves animation on when nothing is stored and the machine looks accelerated", async () => {
    render(
      <ThemeProvider>
        <div />
      </ThemeProvider>,
    );
    await waitFor(() => expect(reduceMotionApplied()).toBe(false));
  });

  /**
   * The rule the whole tri-state exists for, and the one a refactor to `||` would silently break:
   * the detection is a heuristic, so a user who has explicitly asked to keep the animation must
   * keep it even on a machine the heuristic wants to switch off.
   */
  it("lets an explicit off beat a machine the detection would switch on", async () => {
    stored.current = false;
    detected.current = true;
    render(
      <ThemeProvider>
        <div />
      </ThemeProvider>,
    );
    // Settle the mount effects, then assert the class was never applied.
    await waitFor(() => expect(document.documentElement.classList.contains("dark")).toBe(false));
    expect(reduceMotionApplied()).toBe(false);
  });

  it("honours an explicit on where the machine looks accelerated", async () => {
    stored.current = true;
    render(
      <ThemeProvider>
        <div />
      </ThemeProvider>,
    );
    await waitFor(() => expect(reduceMotionApplied()).toBe(true));
  });
});

describe("ThemeProvider, a canvas below it", () => {
  // The test DOM resolves custom properties, so a background per theme stands in for `index.css`.
  it("gets the colours of the theme just picked, not the one before it", async () => {
    const style = document.createElement("style");
    style.textContent = ":root{--background:white}:root.dark{--background:black}";
    document.head.append(style);
    let context!: ThemeContextValue;
    function Probe() {
      context = useTheme();
      return null;
    }
    const { container } = render(
      <ThemeProvider>
        <Probe />
        <CanvasHtml
          surface={{
            surfaceId: "s-1",
            title: "Mock",
            html: "<p>hi</p>",
            theme: "maestro",
            sources: [],
            data: {},
            createdAt: 0,
          }}
        />
      </ThemeProvider>,
    );
    const iframe = container.querySelector("iframe")!;
    const post = vi.spyOn(iframe.contentWindow!, "postMessage");
    const lastCss = () =>
      post.mock.calls
        .map(([message]) => message as { type: string; css: string })
        .filter((message) => message.type === "canvas-theme-update")
        .pop()?.css;
    fireEvent.load(iframe);
    await waitFor(() => expect(lastCss()).toContain("--background:white"));

    // System is light here: `matchMedia` in the test setup matches nothing.
    for (const [theme, scheme, background] of [
      ["dark", "dark", "black"],
      ["system", "light", "white"],
      ["light", "light", "white"],
      ["dark", "dark", "black"],
    ] as const) {
      await act(() => context.setTheme(theme));
      expect(lastCss()).toContain(`color-scheme:${scheme}`);
      expect(lastCss()).toContain(`--background:${background}`);
      expect(lastCss()).toContain(
        document.documentElement.style.getPropertyValue("--accent-foreground"),
      );
    }
    style.remove();
  });
});

describe("ThemeProvider, saving a setting", () => {
  beforeEach(() => {
    stored.current = null;
    detected.current = false;
    save.mockClear();
    document.documentElement.classList.remove("reduce-motion");
  });

  function Probe({ onValue }: { onValue: (value: ThemeContextValue) => void }) {
    onValue(useTheme());
    return null;
  }

  function renderWithContext() {
    const seen: { current: ThemeContextValue | null } = { current: null };
    render(
      <ThemeProvider>
        <Probe onValue={(value) => (seen.current = value)} />
      </ThemeProvider>,
    );
    return seen;
  }

  it("shows the choice at once", async () => {
    const seen = renderWithContext();
    await act(() => seen.current!.setUiScale("125"));
    expect(seen.current!.uiScale).toBe("125");
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ ui_scale: "125" }));
  });

  // Every setting rolls back the same way; before, the accent and the scale stayed on screen.
  it("rolls every setting back when the save fails", async () => {
    save.mockImplementationOnce(() => Promise.reject(new Error("disk full")));
    const seen = renderWithContext();
    await act(() => seen.current!.setReduceMotion(true));
    expect(seen.current!.reduceMotion).toBe(false);
    expect(reduceMotionApplied()).toBe(false);

    save.mockImplementationOnce(() => Promise.reject(new Error("disk full")));
    await act(() => seen.current!.setGlobalAccentColor(145));
    expect(seen.current!.globalAccentHue).toBeNull();
  });

  it("keeps a newer choice when an older save of the same setting fails", async () => {
    let failFirst: (error: Error) => void = () => {};
    save.mockImplementationOnce(() => new Promise<void>((_, reject) => (failFirst = reject)));
    save.mockImplementationOnce(() => new Promise<void>(() => {}));
    const seen = renderWithContext();
    await waitFor(() => expect(seen.current).not.toBeNull());

    let first!: Promise<void>;
    act(() => {
      first = seen.current!.setUiScale("115");
    });
    act(() => {
      void seen.current!.setUiScale("130");
    });
    await act(async () => {
      failFirst(new Error("disk full"));
      await first;
    });
    expect(seen.current!.uiScale).toBe("130");
  });
});
