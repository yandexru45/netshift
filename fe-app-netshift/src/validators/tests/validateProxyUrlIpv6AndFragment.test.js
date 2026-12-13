import { describe, expect, it } from 'vitest';
import { validateProxyUrl } from '../validateProxyUrl';

describe('proxy URL IPv6 hosts and #fragment spaces', () => {
  const validUrls = [
    'vless://11111111-2222-3333-4444-555555555555@[2001:db8::1]:443?type=tcp&security=tls#My Server',
    'trojan://secret@[2001:db8::1]:443?sni=example.com#My Server',
    'hy2://secret@[2001:db8::1]:443?sni=example.com#My Server',
    'ss://YWVzLTI1Ni1nY206cGFzcw==@[2001:db8::1]:8388#My Server',
    'socks5://user:pass@[2001:db8::1]:1080#My Server',
    'naive+https://user:pass@[2001:db8::1]:443#My Server',
    'tuic://11111111-2222-3333-4444-555555555555:secret@[2001:db8::1]:443#My Server',
    'anytls://secret@[2001:db8::1]:443#My Server',
  ];

  it.each(validUrls)('accepts %s', (url) => {
    expect(validateProxyUrl(url).valid).toBe(true);
  });

  it('still rejects spaces before #fragment', () => {
    expect(
      validateProxyUrl(
        'vless://11111111-2222-3333-4444-555555555555@example.com:443?type=tcp&security=tls#ok'.replace(
          'example.com',
          'bad host.com',
        ),
      ).valid,
    ).toBe(false);
  });
});
