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
