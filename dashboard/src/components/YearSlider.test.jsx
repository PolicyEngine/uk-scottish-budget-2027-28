import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import YearSlider, { PLAY_STEP_MS } from "./YearSlider";

const YEARS = [2026, 2027, 2028];

function Band({ start = 2026 }) {
  const [year, setYear] = useState(start);
  return <YearSlider years={YEARS} selectedYear={year} onYearChange={setYear} />;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the year pill's Play", () => {
  it("steps through the years and stops at the last, with no update while rendering", () => {
    vi.useFakeTimers();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<Band />);
    fireEvent.click(screen.getByRole("button", { name: /^Year 2026-27/ }));
    fireEvent.click(screen.getByRole("button", { name: /Play through years/ }));
    act(() => vi.advanceTimersByTime(PLAY_STEP_MS));
    expect(screen.getByRole("button", { name: /^Playing 2027-28/ })).toBeTruthy();
    act(() => vi.advanceTimersByTime(PLAY_STEP_MS));
    expect(screen.getByRole("button", { name: /^Playing 2028-29/ })).toBeTruthy();
    // At the last year it stops by itself
    act(() => vi.advanceTimersByTime(PLAY_STEP_MS));
    expect(screen.getByRole("button", { name: /^Year 2028-29/ })).toBeTruthy();
    act(() => vi.advanceTimersByTime(PLAY_STEP_MS * 2));
    expect(screen.getByRole("button", { name: /^Year 2028-29/ })).toBeTruthy();
    expect(errors.mock.calls.flat().join(" ")).not.toMatch(/while rendering a different component/);
    errors.mockRestore();
  });
});
