import type { ClashAPI, NetShift } from '../netshift/types';

const DEFAULT_URLTEST_TOLERANCE_MS = 50;
const MAX_GROUP_HOPS = 8;

function fmt(template: string, ...args: Array<string | number>): string {
  let index = 0;

  return template.replace(/%s/g, () => String(args[index++] ?? ''));
}

function isGroupType(proxy?: ClashAPI.ProxyBase): boolean {
  const type = proxy?.type?.toLowerCase();

  return type === 'selector' || type === 'urltest' || type === 'fallback';
}

function isUrlTestType(proxy?: ClashAPI.ProxyBase): boolean {
  return proxy?.type?.toLowerCase() === 'urltest';
}

function latestDelay(proxy?: ClashAPI.ProxyBase): number {
  const history = proxy?.history;

  if (!Array.isArray(history) || history.length === 0) {
    return 0;
  }

  return history[history.length - 1]?.delay || 0;
}

function resolveLeafCode(
  startCode: string,
  proxies: Map<string, ClashAPI.ProxyBase>,
): string | undefined {
  const visited = new Set<string>();
  let current: string | undefined = startCode;

  for (let hop = 0; hop < MAX_GROUP_HOPS && current; hop += 1) {
    if (visited.has(current)) {
      return undefined;
    }
    visited.add(current);

    const proxy = proxies.get(current);
    if (!proxy) {
      return current;
    }

    if (!isGroupType(proxy)) {
      return current;
    }

    if (!proxy.now) {
      return undefined;
    }

    current = proxy.now;
  }

  return current && !isGroupType(proxies.get(current)) ? current : undefined;
}

function findGroupOrNodeDelay(
  code: string,
  proxies: Map<string, ClashAPI.ProxyBase>,
): number {
  const proxy = proxies.get(code);
  const leaf = resolveLeafCode(code, proxies);
  const leafDelay = leaf ? latestDelay(proxies.get(leaf)) : 0;

  if (leafDelay > 0) {
    return leafDelay;
  }

  const groupDelay = latestDelay(proxy);
  if (groupDelay > 0) {
    return groupDelay;
  }

  let best = 0;
  for (const memberCode of proxy?.all ?? []) {
    const memberDelay = latestDelay(proxies.get(memberCode));
    if (memberDelay > 0 && (best === 0 || memberDelay < best)) {
      best = memberDelay;
    }
  }

  return best;
}

export interface SectionSelectionOptions {
  priority_mode?: string;
  urltest_tolerance?: string;
  failover_direct?: string;
  stable_selection?: string;
}

export function describeSectionSelection(
  sectionName: string,
  options: SectionSelectionOptions,
  proxies: Map<string, ClashAPI.ProxyBase>,
  displayNamesByCode?: Map<string, string>,
): NetShift.SectionSelectionInfo | undefined {
  const failoverProxy = proxies.get(`${sectionName}-out-failover`);
  const failoverActive = failoverProxy?.now === 'direct-out';
  const selector = proxies.get(`${sectionName}-out`);

  if (!selector || !Array.isArray(selector.all) || selector.all.length === 0) {
    return failoverActive
      ? { mode: 'single', failoverActive: true }
      : undefined;
  }

  const nameOf = (code?: string): string | undefined => {
    if (!code) {
      return undefined;
    }

    return displayNamesByCode?.get(code) || proxies.get(code)?.name || code;
  };

  const urltestCode = `${sectionName}-urltest-out`;
  const stableCode = `${sectionName}-stable-out`;
  const hasUrltest =
    selector.all.includes(urltestCode) && proxies.has(urltestCode);
  const hasStable =
    selector.all.includes(stableCode) && proxies.has(stableCode);
  const crossGroupUrltest = selector.all.find(
    (code) => code.startsWith('⚡ ') && isUrlTestType(proxies.get(code)),
  );

  let defaultAutoCode: string | undefined;
  if (options.stable_selection === '1' && hasStable) {
    defaultAutoCode = stableCode;
  } else if (hasUrltest) {
    defaultAutoCode = urltestCode;
  } else if (hasStable) {
    defaultAutoCode = stableCode;
  } else if (crossGroupUrltest) {
    defaultAutoCode = crossGroupUrltest;
  }

  const now = selector.now;
  const parsedTolerance = Number(options.urltest_tolerance);
  const toleranceMs =
    Number.isFinite(parsedTolerance) && parsedTolerance > 0
      ? parsedTolerance
      : DEFAULT_URLTEST_TOLERANCE_MS;

  if (options.priority_mode === '1') {
    const leaf = now ? resolveLeafCode(now, proxies) : undefined;

    return {
      mode: 'priority',
      failoverActive,
      ...(leaf ? { activeNodeName: nameOf(leaf) } : {}),
    };
  }

  if (now && now === stableCode) {
    const leaf = resolveLeafCode(stableCode, proxies);

    return {
      mode: 'auto_stable',
      failoverActive,
      autoGroupCode: stableCode,
      ...(leaf && leaf !== stableCode ? { activeNodeName: nameOf(leaf) } : {}),
    };
  }

  if (
    now &&
    (now === urltestCode ||
      now === defaultAutoCode ||
      (!defaultAutoCode && isUrlTestType(proxies.get(now))))
  ) {
    const leaf = resolveLeafCode(now, proxies);

    return {
      mode: 'auto_fastest',
      failoverActive,
      autoGroupCode: now,
      toleranceMs,
      ...(leaf && leaf !== now ? { activeNodeName: nameOf(leaf) } : {}),
    };
  }

  if (now && defaultAutoCode) {
    const pinnedDelay = findGroupOrNodeDelay(now, proxies);
    const autoDelay = findGroupOrNodeDelay(defaultAutoCode, proxies);
    const deltaVsAutoMs =
      pinnedDelay > 0 && autoDelay > 0 ? pinnedDelay - autoDelay : null;
    const selectedName = nameOf(now);
    const leaf = resolveLeafCode(now, proxies);
    const leafName = leaf && leaf !== now ? nameOf(leaf) : undefined;
    const activeNodeName =
      selectedName && leafName && leafName !== selectedName
        ? `${selectedName} → ${leafName}`
        : selectedName;

    return {
      mode: 'manual',
      failoverActive,
      ...(activeNodeName ? { activeNodeName } : {}),
      autoGroupCode: defaultAutoCode,
      deltaVsAutoMs,
    };
  }

  if (failoverActive) {
    return { mode: 'single', failoverActive: true };
  }

  return undefined;
}

export function formatSelectionReason(
  info: NetShift.SectionSelectionInfo,
): string | null {
  switch (info.mode) {
    case 'auto_fastest':
      if (info.activeNodeName && info.toleranceMs) {
        return fmt(
          _('Auto (fastest): %s · tolerance %s ms'),
          info.activeNodeName,
          info.toleranceMs,
        );
      }
      if (info.toleranceMs) {
        return fmt(_('Auto (fastest) · tolerance %s ms'), info.toleranceMs);
      }
      return _('Auto (fastest)');

    case 'auto_stable':
      if (info.activeNodeName) {
        return fmt(_('Auto (stable): %s'), info.activeNodeName);
      }
      return _('Auto (stable)');

    case 'priority':
      if (info.activeNodeName) {
        return fmt(_('Priority mode (list order): %s'), info.activeNodeName);
      }
      return _('Priority mode (list order)');

    case 'manual':
      if (info.activeNodeName && typeof info.deltaVsAutoMs === 'number') {
        const sign = info.deltaVsAutoMs > 0 ? '+' : '';

        return fmt(
          _('Manual selection: %s (%s%s ms vs auto)'),
          info.activeNodeName,
          sign,
          info.deltaVsAutoMs,
        );
      }
      if (info.activeNodeName) {
        return fmt(_('Manual selection: %s'), info.activeNodeName);
      }
      if (typeof info.deltaVsAutoMs === 'number') {
        const sign = info.deltaVsAutoMs > 0 ? '+' : '';

        return fmt(
          _('Manual selection (%s%s ms vs auto)'),
          sign,
          info.deltaVsAutoMs,
        );
      }
      return _('Manual selection');

    default:
      return null;
  }
}
