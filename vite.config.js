import { defineConfig } from 'vite';

// The IntentForge gateway sends no CORS headers, so the browser UI must
// talk to it same-origin. In dev/preview, /api is proxied to the public
// gateway (https://api.oxiverse.com by default). Override the target with
// INTENTFORGE_API_TARGET (e.g. http://localhost:14000 for a local tunnel
// forwarder). Production: serve this build behind the same host/reverse
// proxy as the API, or set VITE_API_BASE to an absolute same-proxy prefix.
const target = process.env.INTENTFORGE_API_TARGET || 'https://api.oxiverse.com';
const proxy = {
  '/api': {
    target,
    changeOrigin: true,
    rewrite: (p) => p.replace(/^\/api/, ''),
  },
};

export default defineConfig({
  // allowedHosts: dev/testing only — lets a Cloudflare quick-tunnel hostname
  // (or host.docker.internal) reach the dev server for browser QA. Production
  // builds are static files served by the real host, where this is inert.
  server: { port: 5173, proxy, allowedHosts: true },
  preview: { port: 5173, proxy, allowedHosts: true },
});
