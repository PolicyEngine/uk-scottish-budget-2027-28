// Every test runs with every view (and every section) published, whatever phase the committed
// setting (src/lib/publishedViews.json) is in, so the views it hides keep
// their tests. A test of the committed setting takes it back:
// vi.unmock("../lib/publishedViews.json") (src/phase1.test.jsx).
import { vi } from "vitest";

vi.mock("../lib/publishedViews.json", async (importOriginal) => {
  const { default: setting } = await importOriginal();
  return { default: { ...setting, published: "everything", hidden_sections: [] } };
});
