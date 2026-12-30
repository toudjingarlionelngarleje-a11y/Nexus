import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: process.env.VENDIAI_STANDALONE === '1' ? 'standalone' : undefined,
  allowedDevOrigins: ['*.e2b.app'],
  poweredByHeader: false,
  devIndicators: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          ...(process.env.VENDIAI_SITE_URL?.startsWith('https://')
            ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000' }]
            : []),
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
        ],
      },
      ...['/proprietaire/:path*', '/securite/:path*', '/api/proprietaire/:path*', '/api/securite/:path*'].map(
        (source) => ({
          source,
          headers: [
            { key: 'X-Frame-Options', value: 'DENY' },
            { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
            { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
            { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          ],
        }),
      ),
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
    ];
  },
};
export default nextConfig;
