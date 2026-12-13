import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildClashEmbedUrl,
  getClashUIUrl,
  getClashWsUrl,
  isClashEmbedMixedContent,
} from '../getClashApiUrl';

describe('getClashApiUrl', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('builds IPv4 and domain URLs with getClashWsUrl and getClashUIUrl', () => {
    vi.stubGlobal('window', {
      location: { hostname: '192.168.1.1', protocol: 'http:' },
    });
    expect(getClashWsUrl()).toBe('ws://192.168.1.1:9090');
    expect(getClashUIUrl()).toBe('http://192.168.1.1:9090/ui');

    vi.stubGlobal('window', {
      location: { hostname: 'router.lan', protocol: 'http:' },
    });
    expect(getClashWsUrl()).toBe('ws://router.lan:9090');
    expect(getClashUIUrl()).toBe('http://router.lan:9090/ui');
  });

  it('brackets IPv6 hostnames in getClashWsUrl and getClashUIUrl', () => {
    vi.stubGlobal('window', {
      location: { hostname: 'fd00::1', protocol: 'http:' },
    });
    expect(getClashWsUrl()).toBe('ws://[fd00::1]:9090');
    expect(getClashUIUrl()).toBe('http://[fd00::1]:9090/ui');

    vi.stubGlobal('window', {
      location: { hostname: '[fd00::1]', protocol: 'http:' },
    });
    expect(getClashWsUrl()).toBe('ws://[fd00::1]:9090');
    expect(getClashUIUrl()).toBe('http://[fd00::1]:9090/ui');
  });

  it('detects mixed content for https:', () => {
    expect(isClashEmbedMixedContent('https:')).toBe(true);
    expect(isClashEmbedMixedContent('http:')).toBe(false);
  });

  it('builds metacubexd embed URL with and without secret', () => {
    expect(
      buildClashEmbedUrl({
        hostname: '192.168.1.1',
        preset: 'metacubexd',
        secret: 's3cr3t+a&b',
      }),
    ).toBe(
      'http://192.168.1.1:9090/ui/#/setup?hostname=192.168.1.1&port=9090&http=1&secret=s3cr3t%2Ba%26b',
    );

    expect(
      buildClashEmbedUrl({
        hostname: 'router.lan',
        port: 9091,
        preset: 'metacubexd',
        secret: '',
      }),
    ).toBe(
      'http://router.lan:9091/ui/#/setup?hostname=router.lan&port=9091&http=1',
    );
  });

  it('builds yacd embed URL with light/dark theme and IPv6 handling', () => {
    expect(
      buildClashEmbedUrl({
        hostname: 'fd00::1',
        preset: 'yacd',
        darkTheme: true,
        secret: 'abc',
      }),
    ).toBe(
      'http://[fd00::1]:9090/ui/?hostname=fd00%3A%3A1&port=9090&theme=dark&title=NetShift&secret=abc',
    );

    expect(
      buildClashEmbedUrl({
        hostname: '[fd00::1]',
        preset: 'yacd',
        darkTheme: false,
      }),
    ).toBe(
      'http://[fd00::1]:9090/ui/?hostname=fd00%3A%3A1&port=9090&theme=light&title=NetShift',
    );
  });

  it('builds miboard embed URL', () => {
    expect(
      buildClashEmbedUrl({
        hostname: '192.168.1.1',
        preset: 'miboard',
        secret: 'tok',
      }),
    ).toBe(
      'http://192.168.1.1:9090/ui/?hostname=192.168.1.1&port=9090&http=1&label=NetShift&disableUpgradeCore=1&hideMode=1&disableTunMode=1&secret=tok',
    );
  });

  it('builds custom/fallback embed URL', () => {
    expect(
      buildClashEmbedUrl({
        hostname: '192.168.1.1',
        preset: 'custom',
      }),
    ).toBe(
      'http://192.168.1.1:9090/ui/?hostname=192.168.1.1&port=9090&http=1#/setup?hostname=192.168.1.1&port=9090&http=1',
    );
  });
});
