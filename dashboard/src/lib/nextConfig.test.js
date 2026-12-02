import { expect, it } from "vitest";
import nextConfig from "../../next.config.mjs";
import { basePath } from "./basePath.json";

// Vercel's links open the root of the deployment, where nothing else answers.
it("sends the root of the app's own hosts to the page", async () => {
  expect(await nextConfig.redirects()).toEqual([{ source: "/", destination: basePath, basePath: false, permanent: false }]);
});
