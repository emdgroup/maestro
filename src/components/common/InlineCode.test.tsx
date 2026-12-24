import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { InlineCode } from "./InlineCode";

it("draws backticked parts as code and leaves a lone backtick alone", () => {
  const { container, rerender } = render(<InlineCode text="Make `notes done` say `why`" />);
  expect(container.textContent).toBe("Make notes done say why");
  expect([...container.querySelectorAll("code")].map((c) => c.textContent)).toEqual([
    "notes done",
    "why",
  ]);
  rerender(<InlineCode text="a ` b" />);
  expect(container.textContent).toBe("a ` b");
  expect(container.querySelector("code")).toBeNull();
});
