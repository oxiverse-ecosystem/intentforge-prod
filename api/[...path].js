export const config = { runtime: 'edge' };

const UPSTREAM_ORIGIN = 'https://api.oxiverse.com';

function isPublicIp(ip) {
  if (!ip) return false;
  const s = ip.trim();
  if (!s || s === '::1' || s === '127.0.0.1') return false;
  if (s.startsWith('10.') || s.startsWith('192.168.') || s.startsWith('169.254.')) return false;
  const m172 = /^172\.(\d+)\./.exec(s);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return false;
  }
  const lower = s.toLowerCase();
  if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')) return false;
  return true;
}

function resolveViewerIp(headers) {
  // search.oxiverse.com sits behind Cloudflare -> Vercel Edge, so cf-connecting-ip
  // is set by Cloudflare at the edge. Fall back to x-real-ip, then first public xff hop.
  const cf = headers.get('cf-connecting-ip');
  if (isPublicIp(cf)) return cf.trim();
  const realIp = headers.get('x-real-ip');
  if (isPublicIp(realIp)) return realIp.trim();
  const xff = headers.get('x-forwarded-for');
  if (xff) {
    for (const part of xff.split(',')) {
      if (isPublicIp(part)) return part.trim();
    }
  }
  return null;
}

export default async function handler(request) {
  const url = new URL(request.url);
  const upstreamPath = url.pathname.replace(/^\/api(?=\/|$)/, '') || '/';
  const upstreamUrl = `${UPSTREAM_ORIGIN}${upstreamPath}${url.search}`;

  const headers = new Headers();
  const passthrough = [
    'accept',
    'accept-language',
    'authorization',
    'content-type',
    'x-api-key',
  ];
  for (const name of passthrough) {
    const val = request.headers.get(name);
    if (val) headers.set(name, val);
  }

  const viewerIp = resolveViewerIp(request.headers);
  if (viewerIp) {
    headers.set('x-forwarded-for', viewerIp);
  }

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const resp = await fetch(upstreamUrl, {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
  });

  const outHeaders = new Headers(resp.headers);
  outHeaders.delete('content-encoding');
  outHeaders.delete('content-length');
  outHeaders.set('cache-control', 'no-store');

  return new Response(resp.body, {
    status: resp.status,
    statusText: resp.statusText,
    headers: outHeaders,
  });
}
