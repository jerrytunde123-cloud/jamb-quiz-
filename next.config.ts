import type { NextConfig } from "next";
import os from "node:os";

/**
 * The dev server only trusts `localhost` by default. When previewing from a
 * phone on the same Wi-Fi the browser connects over the machine's LAN IP, and
 * Next.js blocks its own dev assets (which stops the page from hydrating — the
 * subject list renders but taps do nothing). Allow every local IPv4 address.
 */
function localDevOrigins(): string[] {
  const origins = new Set<string>(["localhost"]);

  for (const interfaces of Object.values(os.networkInterfaces())) {
    for (const address of interfaces ?? []) {
      if (address.internal) continue;
      if (String(address.family) === "IPv4") origins.add(address.address);
    }
  }

  return [...origins];
}

const nextConfig: NextConfig = {
  allowedDevOrigins: localDevOrigins(),
};

export default nextConfig;
