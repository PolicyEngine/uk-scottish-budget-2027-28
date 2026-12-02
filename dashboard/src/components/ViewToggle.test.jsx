import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import ViewToggle from "./ViewToggle";

afterEach(cleanup);

function Toggle() {
  const [view, setView] = useState("chart");
  return <ViewToggle value={view} onChange={setView} name="a card" />;
}

describe("the chart or table toggle", () => {
  it("moves focus with the checked option under the arrow keys", async () => {
    render(<Toggle />);
    const chart = screen.getByRole("radio", { name: "Show as chart" });
    chart.focus();
    fireEvent.keyDown(screen.getByRole("radiogroup"), { key: "ArrowRight" });
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const table = screen.getByRole("radio", { name: "Show as table" });
    expect(table.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(table);
  });
});
