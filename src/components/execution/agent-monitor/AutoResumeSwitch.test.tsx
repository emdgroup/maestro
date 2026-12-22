import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AutoResumeSwitch } from "./SessionUsageMeters";

const api = vi.hoisted(() => ({ agentAutoResume: vi.fn() }));
vi.mock("@/lib/tauri-utils", () => ({ api }));

describe("AutoResumeSwitch", () => {
  it("reads the daemon's switch and turns it off", async () => {
    api.agentAutoResume.mockImplementation((_c, _a, enabled: boolean | null) =>
      Promise.resolve(enabled ?? true),
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AutoResumeSwitch connection={{ type: "local" }} agentId="claude-acp" />
      </QueryClientProvider>,
    );
    const toggle = screen.getByRole("switch", { name: /Resume when the limit resets/ });
    await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "true"));
    expect(api.agentAutoResume).toHaveBeenCalledWith({ type: "local" }, "claude-acp", null);

    await userEvent.setup().click(toggle);
    await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "false"));
    expect(api.agentAutoResume).toHaveBeenLastCalledWith({ type: "local" }, "claude-acp", false);
  });
});
