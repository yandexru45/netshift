import { describe, expect, it } from 'vitest';
import {
  describeVpnStatus,
  formatHandshakeAge,
  parseVpnStatus,
  VPN_HANDSHAKE_STALE_SECONDS,
} from '../vpnStatus';

const NOW = 1790000000;

describe('parseVpnStatus', () => {
  it('parses valid JSON string and object payloads', () => {
    const raw = {
      awg_sec: {
        interface: 'awg0',
        up: true,
        operstate: 'unknown',
        rx_bytes: 1048576,
        tx_bytes: 524288,
        proto: 'amneziawg',
        endpoint: '1.2.3.4:51820',
        latest_handshake: NOW - 45,
      },
      other_sec: {
        interface: 'tun0',
        up: false,
        operstate: 'down',
        rx_bytes: -5,
        tx_bytes: 'bad',
        proto: 'openvpn',
        endpoint: '',
        latest_handshake: 0,
      },
    };

    const parsed = parseVpnStatus(JSON.stringify(raw));

    expect(parsed.awg_sec).toEqual(raw.awg_sec);
    expect(parsed.other_sec).toEqual({
      interface: 'tun0',
      up: false,
      operstate: 'down',
      rx_bytes: 0,
      tx_bytes: 0,
      proto: 'other',
      endpoint: '',
      latest_handshake: 0,
    });
  });

  it('survives invalid payloads', () => {
    expect(parseVpnStatus('not-json')).toEqual({});
    expect(parseVpnStatus(null)).toEqual({});
    expect(parseVpnStatus([])).toEqual({});
  });
});

describe('formatHandshakeAge', () => {
  it('formats seconds, minutes, hours and days', () => {
    expect(formatHandshakeAge(0, NOW)).toBeNull();
    expect(formatHandshakeAge(NOW - 35, NOW)).toBe('35s ago');
    expect(formatHandshakeAge(NOW - 180, NOW)).toBe('3m ago');
    expect(formatHandshakeAge(NOW - 7200, NOW)).toBe('2h ago');
    expect(formatHandshakeAge(NOW - 2 * 86400, NOW)).toBe('2d ago');
  });
});

describe('describeVpnStatus', () => {
  it('describes active AmneziaWG tunnel with fresh handshake', () => {
    const summary = describeVpnStatus(
      {
        interface: 'awg0',
        up: true,
        operstate: 'unknown',
        rx_bytes: 2048,
        tx_bytes: 1024,
        proto: 'amneziawg',
        endpoint: '1.2.3.4:51820',
        latest_handshake: NOW - VPN_HANDSHAKE_STALE_SECONDS,
      },
      NOW,
    );

    expect(summary.stateLabel).toBe('UP');
    expect(summary.protocolLabel).toBe('AmneziaWG');
    expect(summary.handshakeAge).toBe('3m ago');
    expect(summary.handshakeStale).toBe(false);
    expect(summary.noHandshake).toBe(false);
    expect(summary.endpoint).toBe('1.2.3.4:51820');
  });

  it('flags handshake stale when older than 3 minutes', () => {
    const summary = describeVpnStatus(
      {
        interface: 'wg0',
        up: true,
        operstate: 'unknown',
        rx_bytes: 0,
        tx_bytes: 0,
        proto: 'wireguard',
        endpoint: '5.6.7.8:51820',
        latest_handshake: NOW - VPN_HANDSHAKE_STALE_SECONDS - 1,
      },
      NOW,
    );

    expect(summary.protocolLabel).toBe('WireGuard');
    expect(summary.handshakeStale).toBe(true);
  });

  it('marks noHandshake for WireGuard/AmneziaWG when latest_handshake is 0', () => {
    const wgSummary = describeVpnStatus(
      {
        interface: 'wg0',
        up: false,
        operstate: 'down',
        rx_bytes: 0,
        tx_bytes: 0,
        proto: 'wireguard',
        endpoint: '',
        latest_handshake: 0,
      },
      NOW,
    );
    expect(wgSummary.stateLabel).toBe('DOWN');
    expect(wgSummary.noHandshake).toBe(true);
    expect(wgSummary.handshakeStale).toBe(false);

    const otherSummary = describeVpnStatus(
      {
        interface: 'tun0',
        up: true,
        operstate: 'up',
        rx_bytes: 100,
        tx_bytes: 200,
        proto: 'other',
        endpoint: '',
        latest_handshake: 0,
      },
      NOW,
    );
    expect(otherSummary.protocolLabel).toBe('tun0');
    expect(otherSummary.noHandshake).toBe(false);
  });
});
