/* global Buffer */
import { afterEach, describe, expect, it } from 'vitest';
import { validateProxyUrl } from '../validateProxyUrl';
import {
  UNKNOWN_CORE_CAPABILITIES,
  parseCoreCapabilities,
  setCoreCapabilities,
} from '../../helpers/coreCapabilities';

const HY2 = 'hysteria2://secret@example.com:443?sni=example.com';
const VMESS =
  'vmess://' +
  Buffer.from(
    JSON.stringify({
      v: '2',
      ps: 'n',
      add: 'example.com',
      port: '443',
      id: '11111111-2222-3333-4444-555555555555',
      aid: '0',
      net: 'tcp',
    }),
  ).toString('base64');

describe('links the core cannot carry', () => {
  afterEach(() => setCoreCapabilities({ ...UNKNOWN_CORE_CAPABILITIES }));

  it('are accepted while the core is unknown', () => {
    expect(validateProxyUrl(HY2).valid).toBe(true);
  });

  it('Hysteria2 is refused on a core without QUIC', () => {
    setCoreCapabilities(parseCoreCapabilities({ quic: false }));
    expect(validateProxyUrl(HY2).valid).toBe(false);
    expect(validateProxyUrl(HY2).message).toContain('QUIC');
  });

  it('VMess is refused on a core that is not extended', () => {
    setCoreCapabilities(parseCoreCapabilities({ vmess: false }));
    expect(validateProxyUrl(VMESS).valid).toBe(false);
  });

  it('VMess passes on the extended core', () => {
    setCoreCapabilities(parseCoreCapabilities({ vmess: true }));
    expect(validateProxyUrl(VMESS).valid).toBe(true);
  });

  it('XHTTP and splithttp are refused when xhttp capability is false', () => {
    setCoreCapabilities(parseCoreCapabilities({ xhttp: false }));
    expect(
      validateProxyUrl(
        'vless://11111111-2222-3333-4444-555555555555@example.com:443?type=xhttp&security=tls',
      ).valid,
    ).toBe(false);
    expect(
      validateProxyUrl(
        'vless://11111111-2222-3333-4444-555555555555@example.com:443?type=splithttp&security=tls',
      ).valid,
    ).toBe(false);
  });

  it('XHTTP and splithttp pass when xhttp capability is true', () => {
    setCoreCapabilities(parseCoreCapabilities({ xhttp: true }));
    expect(
      validateProxyUrl(
        'vless://11111111-2222-3333-4444-555555555555@example.com:443?type=xhttp&security=tls',
      ).valid,
    ).toBe(true);
    expect(
      validateProxyUrl(
        'vless://11111111-2222-3333-4444-555555555555@example.com:443?type=splithttp&security=tls',
      ).valid,
    ).toBe(true);
  });

  it('NaiveProxy is refused when naive capability is false', () => {
    setCoreCapabilities(parseCoreCapabilities({ naive: false }));
    expect(
      validateProxyUrl('naive+https://user:pass@example.com:443').valid,
    ).toBe(false);
  });
});
