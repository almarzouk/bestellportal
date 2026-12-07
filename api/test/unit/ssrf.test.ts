import { describe, expect, it } from 'vitest';
import { assertPublicUrl, isPrivateAddress } from '../../src/lib/ssrf.js';

describe('SSRF-Schutz für Webhooks', () => {
  it('erkennt interne Adressen', () => {
    for (const ip of [
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '::1',
      'fd00::1',
      'fe80::1',
      '::ffff:127.0.0.1',
    ]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
  });
  it('lässt öffentliche Adressen zu', () => {
    for (const ip of ['8.8.8.8', '172.32.0.1', '185.10.20.30', '2a00:1450:4001::1'])
      expect(isPrivateAddress(ip), ip).toBe(false);
  });
  it('lehnt HTTP und interne IP-Ziele ab, erlaubt freigegebene Herkunft', async () => {
    await expect(assertPublicUrl('http://example.org/hook')).rejects.toThrow(/HTTPS/);
    await expect(assertPublicUrl('https://127.0.0.1/hook')).rejects.toThrow(/intern/);
    await expect(assertPublicUrl('https://[::1]/hook')).rejects.toThrow(/intern/);
    await expect(
      assertPublicUrl('http://127.0.0.1:4311/webhooks', ['http://127.0.0.1:4311']),
    ).resolves.toBeUndefined();
  });
});
