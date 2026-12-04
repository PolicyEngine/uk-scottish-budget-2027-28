import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  DownloadContext,
  PACKAGE_POLICIES,
  PackageDownloads,
  PublishedDownloads,
  notIncludedLabel,
  policiesLabel,
  useDownloadContext,
} from "./downloadContext";
import { downloadFrame, frameSvg } from "./exportFrame";

afterEach(cleanup);

function Shows() {
  const { policies, provisional } = useDownloadContext();
  return <p data-testid="context">{`${policies} | ${provisional}`}</p>;
}

function ShowsNotIncluded() {
  return <p data-testid="not-included">{String(useDownloadContext().notIncluded)}</p>;
}

describe("the policies a download names", () => {
  const policies = [
    { id: "a", name: "Alpha" },
    { id: "b", name: "Beta" },
  ];

  it("are all of them, some of them, or the one there is", () => {
    expect(policiesLabel(["a", "b"], policies)).toBe("All 2 policies");
    expect(policiesLabel(["a"], policies)).toBe("Alpha");
    expect(policiesLabel(["a"], policies.slice(0, 1))).toBe("Alpha");
    expect(policiesLabel([], policies)).toBeNull();
  });

  it("say which policies are held from the population results", () => {
    expect(notIncludedLabel([])).toBeNull();
    expect(notIncludedLabel(policies)).toBe("Not included: Alpha, Beta (results under review)");
    render(
      <DownloadContext.Provider value={{ policies: "Beta", provisional: null, notIncluded: notIncludedLabel(policies.slice(0, 1)) }}>
        <PackageDownloads>
          <ShowsNotIncluded />
        </PackageDownloads>
      </DownloadContext.Provider>,
    );
    // The package leaves it out too
    expect(screen.getByTestId("not-included").textContent).toBe("Not included: Alpha (results under review)");
    cleanup();
    // Hand-built households have it
    render(
      <DownloadContext.Provider value={{ policies: "Beta", provisional: null, notIncluded: notIncludedLabel(policies.slice(0, 1)) }}>
        <PackageDownloads households>
          <ShowsNotIncluded />
        </PackageDownloads>
      </DownloadContext.Provider>,
    );
    expect(screen.getByTestId("not-included").textContent).toBe("null");
    cleanup();
    // Another body's figures are not ours to have left it out of
    render(
      <DownloadContext.Provider value={{ policies: "Beta", provisional: null, notIncluded: "Not included: Alpha" }}>
        <PublishedDownloads>
          <ShowsNotIncluded />
        </PublishedDownloads>
      </DownloadContext.Provider>,
    );
    expect(screen.getByTestId("not-included").textContent).toBe("null");
  });
});

describe("downloads of the package run", () => {
  it("say every measure together, whatever is selected, and keep the provisional label", () => {
    render(
      <DownloadContext.Provider value={{ policies: "One selected policy", provisional: "Placeholder figures" }}>
        <PackageDownloads>
          <Shows />
        </PackageDownloads>
      </DownloadContext.Provider>,
    );
    expect(screen.getByTestId("context").textContent).toBe(`${PACKAGE_POLICIES} | Placeholder figures`);
  });
});

describe("downloads of figures another body publishes", () => {
  it("name no policies and carry no provisional label of ours", () => {
    render(
      <DownloadContext.Provider value={{ policies: "One selected policy", provisional: "Placeholder figures" }}>
        <PublishedDownloads>
          <Shows />
        </PublishedDownloads>
      </DownloadContext.Provider>,
    );
    expect(screen.getByTestId("context").textContent).toBe("null | null");
  });
});

describe("an image's notes", () => {
  const built = {
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><rect width="200" height="100"/></svg>',
    width: 200,
    height: 100,
  };

  it("go under the plot, so a missing bar or point is explained away from the page", async () => {
    const withNotes = await frameSvg(built, downloadFrame({ title: "A chart", notes: ["Withheld: Measure B, 2027-28."] }));
    const without = await frameSvg(built, downloadFrame({ title: "A chart" }));
    expect(withNotes.svg).toContain("Withheld: Measure B, 2027-28.");
    expect(withNotes.height).toBeGreaterThan(without.height);
  });
});
