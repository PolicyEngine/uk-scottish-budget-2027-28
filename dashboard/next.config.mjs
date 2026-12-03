/** @type {import('next').NextConfig} */
// One source for the base path: the components read the same file for plain
// <img src> URLs.
import basePathConfig from "./src/lib/basePath.json" with { type: "json" };
import { robotsHeaders } from "./src/lib/release.mjs";

const { basePath } = basePathConfig;

const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@policyengine/ui-kit"],
  basePath,
  // MOCK RESULTS BRANCH ONLY, never merge: this branch's results.json holds
  // mock figures, so every build of it carries the MOCK banner. A build with
  // NEXT_PUBLIC_RELEASE=1 is refused beside it (src/lib/release.mjs).
  env: { NEXT_PUBLIC_MOCK: "1" },
  // Until the release switch (src/lib/release.mjs): every page carries
  // X-Robots-Tag "noindex, nofollow".
  async headers() {
    return robotsHeaders();
  },
  // Nothing else answers at the root of the app's own hosts, and Vercel's
  // links open it: send it to the page.
  async redirects() {
    return [{ source: "/", destination: basePath, basePath: false, permanent: false }];
  },
};

export default nextConfig;
