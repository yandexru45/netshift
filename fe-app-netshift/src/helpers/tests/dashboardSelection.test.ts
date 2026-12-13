import { describe, expect, it } from 'vitest';
import {
  describeSectionSelection,
  formatSelectionReason,
} from '../dashboardSelection';
import type { ClashAPI } from '../../netshift/types';

function makeProxies(
  entries: Record<string, Partial<ClashAPI.ProxyBase>>,
): Map<string, ClashAPI.ProxyBase> {
  return new Map(
    Object.entries(entries).map(([code, patch]) => [
      code,
      { type: 'VLESS', name: code, udp: true, history: [], ...patch },
    ]),
  );
}

describe('describeSectionSelection', () => {
  it('detects auto fastest mode with tolerance and active leaf node', () => {
    const proxies = makeProxies({
      'main-1-out': { history: [{ time: '', delay: 80 }] },
      'main-2-out': { history: [{ time: '', delay: 140 }] },
      'main-urltest-out': {
        type: 'URLTest',
        now: 'main-1-out',
        all: ['main-1-out', 'main-2-out'],
      },
      'main-out': {
        type: 'Selector',
        now: 'main-urltest-out',
        all: ['main-urltest-out', 'main-1-out', 'main-2-out'],
      },
    });
    const names = new Map([['main-1-out', 'NL Amsterdam']]);

    const info = describeSectionSelection(
      'main',
      { urltest_tolerance: '75' },
      proxies,
      names,
    );

    expect(info).toEqual({
      mode: 'auto_fastest',
      failoverActive: false,
      autoGroupCode: 'main-urltest-out',
      toleranceMs: 75,
      activeNodeName: 'NL Amsterdam',
    });
    expect(formatSelectionReason(info!)).toBe(
      'Auto (fastest): NL Amsterdam · tolerance 75 ms',
    );
  });

  it('detects auto stable mode (-stable-out)', () => {
    const proxies = makeProxies({
      'main-1-out': {},
      'main-stable-out': {
        type: 'URLTest',
        now: 'main-1-out',
        all: ['main-1-out'],
      },
      'main-out': {
        type: 'Selector',
        now: 'main-stable-out',
        all: ['main-urltest-out', 'main-stable-out', 'main-1-out'],
      },
    });

    const info = describeSectionSelection(
      'main',
      { stable_selection: '1' },
      proxies,
    );

    expect(info).toEqual({
      mode: 'auto_stable',
      failoverActive: false,
      autoGroupCode: 'main-stable-out',
      activeNodeName: 'main-1-out',
    });
    expect(formatSelectionReason(info!)).toBe('Auto (stable): main-1-out');
  });

  it('detects priority mode and does not mislabel it as manual selection', () => {
    const proxies = makeProxies({
      'main-1-out': {},
      'main-urltest-out': {
        type: 'URLTest',
        now: 'main-1-out',
        all: ['main-1-out'],
      },
      'main-out': {
        type: 'Selector',
        now: 'main-1-out',
        all: ['main-urltest-out', 'main-1-out'],
      },
    });

    const info = describeSectionSelection(
      'main',
      { priority_mode: '1' },
      proxies,
    );

    expect(info?.mode).toBe('priority');
    expect(info?.autoGroupCode).toBeUndefined();
    expect(formatSelectionReason(info!)).toBe(
      'Priority mode (list order): main-1-out',
    );
  });

  it('detects manual pin with latency delta vs auto server and prefers -stable-out when enabled', () => {
    const proxies = makeProxies({
      'main-1-out': { history: [{ time: '', delay: 60 }] },
      'main-2-out': { history: [{ time: '', delay: 185 }] },
      'main-urltest-out': {
        type: 'URLTest',
        now: 'main-1-out',
        all: ['main-1-out', 'main-2-out'],
      },
      'main-stable-out': {
        type: 'URLTest',
        now: 'main-1-out',
        all: ['main-1-out', 'main-2-out'],
      },
      'main-out': {
        type: 'Selector',
        now: 'main-2-out',
        all: [
          'main-urltest-out',
          'main-stable-out',
          'main-1-out',
          'main-2-out',
        ],
      },
    });

    const infoUrltest = describeSectionSelection('main', {}, proxies);
    expect(infoUrltest).toMatchObject({
      mode: 'manual',
      autoGroupCode: 'main-urltest-out',
      deltaVsAutoMs: 125,
    });
    expect(formatSelectionReason(infoUrltest!)).toBe(
      'Manual selection: main-2-out (+125 ms vs auto)',
    );

    const infoStable = describeSectionSelection(
      'main',
      { stable_selection: '1' },
      proxies,
    );
    expect(infoStable?.autoGroupCode).toBe('main-stable-out');
  });

  it('omits latency delta when delays are unavailable', () => {
    const proxies = makeProxies({
      'main-1-out': {},
      'main-2-out': {},
      'main-urltest-out': {
        type: 'URLTest',
        now: 'main-1-out',
        all: ['main-1-out', 'main-2-out'],
      },
      'main-out': {
        type: 'Selector',
        now: 'main-2-out',
        all: ['main-urltest-out', 'main-1-out', 'main-2-out'],
      },
    });

    const info = describeSectionSelection('main', {}, proxies);
    expect(info?.deltaVsAutoMs).toBeNull();
    expect(formatSelectionReason(info!)).toBe('Manual selection: main-2-out');
  });

  it('classifies a pinned country URLTest group as manual when ⚡ Fastest is the default auto group', () => {
    const proxies = makeProxies({
      'fi1-vless': { history: [{ time: '', delay: 55 }] },
      'de1-vless-ws': { history: [{ time: '', delay: 100 }] },
      'fi Fastest': {
        type: 'URLTest',
        now: 'fi1-vless',
        all: ['fi1-vless'],
      },
      'de Fastest': {
        type: 'URLTest',
        now: 'de1-vless-ws',
        all: ['de1-vless-ws'],
      },
      '⚡ Fastest': {
        type: 'URLTest',
        now: 'fi Fastest',
        all: ['fi Fastest', 'de Fastest'],
      },
      'main-out': {
        type: 'Selector',
        now: 'de Fastest',
        all: ['⚡ Fastest', 'de Fastest', 'fi Fastest'],
      },
    });

    const manualInfo = describeSectionSelection('main', {}, proxies);
    expect(manualInfo).toEqual({
      mode: 'manual',
      failoverActive: false,
      activeNodeName: 'de Fastest → de1-vless-ws',
      autoGroupCode: '⚡ Fastest',
      deltaVsAutoMs: 45,
    });
    expect(formatSelectionReason(manualInfo!)).toBe(
      'Manual selection: de Fastest → de1-vless-ws (+45 ms vs auto)',
    );

    proxies.set('main-out', {
      type: 'Selector',
      name: 'main-out',
      udp: true,
      history: [],
      now: '⚡ Fastest',
      all: ['⚡ Fastest', 'de Fastest', 'fi Fastest'],
    });
    const autoInfo = describeSectionSelection('main', {}, proxies);
    expect(autoInfo).toEqual({
      mode: 'auto_fastest',
      failoverActive: false,
      autoGroupCode: '⚡ Fastest',
      toleranceMs: 50,
      activeNodeName: 'fi1-vless',
    });
  });

  it('detects failover active on both selector and single-outbound sections', () => {
    const proxies = makeProxies({
      'solo-out': { type: 'VLESS' },
      'solo-out-failover': {
        type: 'Selector',
        now: 'direct-out',
        all: ['solo-out', 'direct-out'],
      },
    });

    const info = describeSectionSelection(
      'solo',
      { failover_direct: '1' },
      proxies,
    );

    expect(info).toEqual({ mode: 'single', failoverActive: true });
    expect(formatSelectionReason(info!)).toBeNull();
  });

  it('returns undefined for plain selector without auto group and without failover', () => {
    const proxies = makeProxies({
      'sel-1-out': {},
      'sel-2-out': {},
      'sel-out': {
        type: 'Selector',
        now: 'sel-1-out',
        all: ['sel-1-out', 'sel-2-out'],
      },
    });

    expect(describeSectionSelection('sel', {}, proxies)).toBeUndefined();
  });
});
