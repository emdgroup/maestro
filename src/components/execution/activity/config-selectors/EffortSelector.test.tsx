import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EffortSelector } from "./EffortSelector";

const LEVELS = [
  { value: "default", name: "Default" },
  { value: "low", name: "Low" },
  { value: "medium", name: "Medium" },
  { value: "high", name: "High" },
];

async function openSlider(value: string, options = LEVELS) {
  const onChange = vi.fn();
  render(
    <EffortSelector
      option={{ id: "effort", name: "Effort", options } as never}
      value={value}
      onChange={onChange}
    />,
  );
  await userEvent.click(screen.getByRole("button"));
  return { onChange, slider: await screen.findByRole("slider", { name: "Effort" }) };
}

describe("EffortSelector", () => {
  /** A running session has no "leave it to the agent", so `default` is not a stop of its own. */
  it("sits on the first level for a value that is not one", async () => {
    const { onChange, slider } = await openSlider("default");
    expect(slider).toHaveAttribute("aria-valuetext", "Low");
    expect(slider).toHaveAttribute("aria-valuemax", "2");

    slider.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(onChange).toHaveBeenLastCalledWith("medium");
  });

  it("snaps a drag to the nearest level", async () => {
    const { onChange, slider } = await openSlider("low");
    // 138px wide leaves 100px between the first and the last stop, which start 19px in.
    slider.getBoundingClientRect = () => ({ left: 0, width: 138 }) as DOMRect;

    fireEvent.mouseDown(slider, { clientX: 19 });
    fireEvent.mouseMove(window, { clientX: 100 });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.mouseUp(window, { clientX: 100 });
    expect(onChange).toHaveBeenCalledExactlyOnceWith("high");
  });

  it("holds still with one level", async () => {
    const { onChange, slider } = await openSlider("low", [{ value: "low", name: "Low" }]);
    slider.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(onChange).toHaveBeenLastCalledWith("low");
    expect(document.body.innerHTML).not.toContain("NaN");
  });
});
