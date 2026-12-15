/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  compress: true,
  poweredByHeader: false,
  async headers() {
    return [
      {
        // Ensure Cloudflare Free never caches authenticated/dynamic API JSON responses
        source: '/api/:path*',
        headers: [
          { key: 'Cache-Control', value: 'private, no-store, max-age=0' }
        ]
      }
    ];
  }
};

export default nextConfig;
