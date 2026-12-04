/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["postgres", "bcryptjs"],
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
  async headers() {
    return [{ source: "/(.*)", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "same-origin" },
    ] }, {
      // Phones must always fetch the newest notification worker, never a cached copy.
      source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }],
    }];
  },
};
export default nextConfig;
