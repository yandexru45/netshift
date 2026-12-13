import type { NetShift } from '../netshift/types';
import { prettyBytes } from './prettyBytes';

export const VPN_HANDSHAKE_STALE_SECONDS = 180;

function fmt(template: string, ...args: Array<string | number>): string {
  let index = 0;

  return template.replace(/%s/g, () => String(args[index++] ?? ''));
}

function asNonNegativeNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : 0;
}

function asProto(value: unknown): NetShift.VpnTunnelStatus['proto'] {
  if (value === 'amneziawg' || value === 'wireguard') {
    return value;
  }

  return 'other';
}

export function parseVpnStatus(input: unknown): NetShift.VpnStatusMap {
  let raw: unknown = input;

  if (typeof input === 'string') {
    try {
      raw = JSON.parse(input);
    } catch {
      return {};
    }
  }

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }

  const result: NetShift.VpnStatusMap = {};

  for (const [section, entry] of Object.entries(raw)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }

    const record = entry as Record<string, unknown>;

    result[section] = {
      interface: typeof record.interface === 'string' ? record.interface : '',
      up: record.up === true,
      operstate: typeof record.operstate === 'string' ? record.operstate : '',
      rx_bytes: asNonNegativeNumber(record.rx_bytes),
      tx_bytes: asNonNegativeNumber(record.tx_bytes),
      proto: asProto(record.proto),
      endpoint: typeof record.endpoint === 'string' ? record.endpoint : '',
      latest_handshake: asNonNegativeNumber(record.latest_handshake),
    };
  }

  return result;
}

export function formatHandshakeAge(
  latestHandshake: number,
  nowSec: number,
): string | null {
  if (!latestHandshake || latestHandshake <= 0) {
    return null;
  }

  const diff = Math.max(0, Math.floor(nowSec - latestHandshake));

  if (diff < 60) {
    return fmt(_('%ss ago'), diff);
  }

  if (diff < 3600) {
    return fmt(_('%sm ago'), Math.floor(diff / 60));
  }

  if (diff < 86400) {
    return fmt(_('%sh ago'), Math.floor(diff / 3600));
  }

  return fmt(_('%sd ago'), Math.floor(diff / 86400));
}

export interface VpnStatusSummary {
  up: boolean;
  stateLabel: string;
  protocolLabel: string;
  interfaceName: string;
  endpoint: string;
  handshakeAge: string | null;
  handshakeStale: boolean;
  noHandshake: boolean;
  rxText: string;
  txText: string;
}

export function describeVpnStatus(
  status: NetShift.VpnTunnelStatus,
  nowSec: number,
): VpnStatusSummary {
  const isWgFamily =
    status.proto === 'amneziawg' || status.proto === 'wireguard';
  const protocolLabel =
    status.proto === 'amneziawg'
      ? 'AmneziaWG'
      : status.proto === 'wireguard'
        ? 'WireGuard'
        : status.interface || 'VPN';
  const handshakeAge = formatHandshakeAge(status.latest_handshake, nowSec);
  const handshakeStale =
    status.latest_handshake > 0 &&
    nowSec - status.latest_handshake > VPN_HANDSHAKE_STALE_SECONDS;

  return {
    up: status.up,
    stateLabel: status.up ? 'UP' : 'DOWN',
    protocolLabel,
    interfaceName: status.interface,
    endpoint: status.endpoint,
    handshakeAge,
    handshakeStale,
    noHandshake: isWgFamily && status.latest_handshake === 0,
    rxText: prettyBytes(status.rx_bytes),
    txText: prettyBytes(status.tx_bytes),
  };
}
