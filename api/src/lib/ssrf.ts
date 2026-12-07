import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

/** true für Loopback-, private, Link-Local-, CGNAT-, Multicast- und reservierte Adressen */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a = 0, b = 0] = ip.split('.').map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  const v6 = ip.toLowerCase();
  if (v6.startsWith('::ffff:')) return isPrivateAddress(v6.slice(7));
  return (
    v6 === '::' ||
    v6 === '::1' ||
    v6.startsWith('fc') ||
    v6.startsWith('fd') ||
    v6.startsWith('fe8') ||
    v6.startsWith('fe9') ||
    v6.startsWith('fea') ||
    v6.startsWith('feb') ||
    v6.startsWith('ff')
  );
}

/**
 * Schutz vor SSRF bei ausgehenden Webhooks: Der Zielname wird aufgelöst und jede
 * interne Adresse abgelehnt (auch wenn ein öffentlicher Name auf 127.0.0.1 zeigt).
 */
export async function assertPublicUrl(raw: string, allowedOrigins: string[] = []): Promise<void> {
  const url = new URL(raw);
  if (allowedOrigins.includes(url.origin)) return;
  if (url.protocol !== 'https:') throw new Error('Nur HTTPS-Ziele sind erlaubt.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host)
    ? [host]
    : (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);
  if (addresses.length === 0 || addresses.some(isPrivateAddress))
    throw new Error('Ziel liegt in einem internen Netz und wird nicht beliefert.');
}
