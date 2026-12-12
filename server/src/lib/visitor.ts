import type { Context } from 'hono';
import type { AppEnv } from '../env';

/**
 * Who a request counts against: the IP address Cloudflare reports. Homes
 * and phones get a whole /64 block of IPv6 addresses, so those are counted
 * as one visitor; otherwise changing address would reset every limit.
 * Null when there is no address: the Worker calling itself (webhooks), as
 * Cloudflare always sets the header on requests from outside.
 */
export function visitorKey(c: Context<AppEnv>): string | null {
  const ip = c.req.header('cf-connecting-ip');
  return ip ? networkOf(ip) : null;
}

export function networkOf(ip: string): string {
  if (!ip.includes(':')) return ip;
  // An IPv4 address written as IPv6, such as ::ffff:203.0.113.9.
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped?.[1]) return mapped[1];
  const [head = '', tail = ''] = ip.toLowerCase().split('::');
  const before = head === '' ? [] : head.split(':');
  const after = tail === '' ? [] : tail.split(':');
  const groups = ip.includes('::')
    ? [
        ...before,
        ...Array<string>(Math.max(0, 8 - before.length - after.length)).fill('0'),
        ...after,
      ]
    : before;
  const network = groups.slice(0, 4).map((group) => Number.parseInt(group, 16).toString(16));
  return `${network.join(':')}::/64`;
}
