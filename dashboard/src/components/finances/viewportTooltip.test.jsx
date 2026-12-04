import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ViewportBox, inHiddenPanel } from "./ViewportTooltip";

afterEach(cleanup);

// A chart's tooltip, drawn in the window, for a chart in a panel that can be hidden
function Panel({ hidden }) {
  return (
    <div className="app">
      <div role="tabpanel" hidden={hidden} data-testid="panel">
        <ViewportBox locate={() => ({ x: 40, y: 40 })}>
          <p>Tip</p>
        </ViewportBox>
      </div>
    </div>
  );
}

const box = () => document.querySelector(".viewport-tooltip");

describe("a tooltip drawn in the window", () => {
  it("is drawn beside its point while its chart is shown", () => {
    render(<Panel hidden={false} />);
    expect(box().style.visibility).toBe("visible");
  });

  it("is not drawn while its chart's panel is hidden, at the window's corner or anywhere", () => {
    render(<Panel hidden />);
    expect(inHiddenPanel(document.querySelector(".viewport-tooltip-probe"))).toBe(true);
    expect(box().style.visibility).toBe("hidden");
    // Nor once the page scrolls, which places it again
    act(() => window.dispatchEvent(new Event("scroll")));
    expect(box().style.visibility).toBe("hidden");
  });

  it("goes when another sub-tab is chosen, and comes back with its own", async () => {
    render(<Panel hidden={false} />);
    const panel = document.querySelector("[data-testid=panel]");
    // The panel is hidden by its attribute, and the chart does not draw again
    await act(async () => {
      panel.setAttribute("hidden", "");
      await Promise.resolve();
    });
    expect(box().style.visibility).toBe("hidden");
    await act(async () => {
      panel.removeAttribute("hidden");
      await Promise.resolve();
    });
    expect(box().style.visibility).toBe("visible");
  });
});
