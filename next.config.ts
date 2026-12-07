import type { NextConfig } from 'next';
import { networkInterfaces } from 'node:os';

const localAddresses = Object.values(networkInterfaces()).flat()
  .flatMap(address => address?.family === 'IPv4' && !address.internal ? [address.address] : []);
const config: NextConfig = {
  distDir: process.env.CARE_AUCTION_E2E === '1' ? '.next/e2e' : '.next',
  devIndicators: false,
  turbopack: { root: process.cwd() },
  outputFileTracingIncludes: { '/*': ['./supabase/prod-ca-2021.crt'] },
  allowedDevOrigins: ['127.0.0.1', ...localAddresses],
};
export default config;
