import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DownloadContext, PACKAGE_POLICIES, PackageDownloads, PublishedDownloads, useDownloadContext } from "./downloadContext";
import { downloadFrame, frameSvg } from "./exportFrame";

afterEach(cleanup);

function Shows() {
  const { policies, provisional } = useDownloadContext();
  return <p data-testid="context">{`${policies} | ${provisional}`}</p>;
}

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
