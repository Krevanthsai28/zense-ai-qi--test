/** @type {import('next').NextConfig} */
const nextConfig = {
  // Required to enable src/instrumentation.ts (Next.js 14)
  experimental: {
    instrumentationHook: true,
    serverComponentsExternalPackages: ['xlsx', 'pdf-parse', 'mammoth'],
  },
};

module.exports = nextConfig;
