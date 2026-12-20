import { parseValueList } from './parseValueList';

export type SectionChipTone = 'neutral' | 'info' | 'warning' | 'accent';

export interface SectionSummaryChip {
  label: string;
  tone: SectionChipTone;
}

function fmt(template: string, ...args: Array<string | number>): string {
  let index = 0;

  return template.replace(/%s/g, () => String(args[index++] ?? ''));
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => asString(item)).filter(Boolean);
  }

  const single = asString(value);

  return single ? [single] : [];
}

function countUserList(
  listType: string,
  dynamicValue: unknown,
  textValue: unknown,
): number {
  if (listType === 'dynamic') {
    return asStringList(dynamicValue).length;
  }

  if (listType === 'text') {
    const text = typeof textValue === 'string' ? textValue : '';

    return parseValueList(text).length;
  }

  return 0;
}

function proxyTypeLabel(proxyConfigType: string): string {
  switch (proxyConfigType) {
    case 'subscription':
      return _('Proxy · Subscription');
    case 'urltest':
    case 'urltest_text':
      return _('Proxy · URLTest');
    case 'selector':
    case 'selector_text':
      return _('Proxy · Selector');
    case 'outbound':
      return _('Proxy · Outbound');
    case 'url':
    default:
      return _('Proxy · URL');
  }
}

export function buildSectionSummaryChips(
  section: Record<string, unknown> | null | undefined,
): SectionSummaryChip[] {
  if (!section || typeof section !== 'object') {
    return [];
  }

  const chips: SectionSummaryChip[] = [];
  const connectionType = asString(section.connection_type) || 'proxy';

  if (asString(section.disabled) === '1') {
    chips.push({ label: _('Disabled'), tone: 'warning' });
  }

  if (connectionType === 'proxy') {
    chips.push({
      label: proxyTypeLabel(asString(section.proxy_config_type)),
      tone: 'accent',
    });

    const detour = asString(section.outbound_detour_section);
    if (detour) {
      chips.push({ label: fmt(_('via %s'), detour), tone: 'info' });
    }

    if (asString(section.failover_direct) === '1') {
      chips.push({ label: _('Failover direct'), tone: 'info' });
    }

    if (asString(section.priority_mode) === '1') {
      chips.push({ label: _('Priority'), tone: 'info' });
    }
  } else if (connectionType === 'vpn') {
    const iface = asString(section.interface);
    chips.push({
      label: iface ? `VPN (${iface})` : 'VPN',
      tone: 'accent',
    });
  } else if (connectionType === 'block') {
    chips.push({ label: _('Block'), tone: 'warning' });
  } else if (connectionType === 'exclusion') {
    chips.push({ label: _('Exclusion'), tone: 'neutral' });
    if (asString(section.bypass_singbox) === '1') {
      chips.push({ label: _('Bypass sing-box'), tone: 'info' });
    }
  } else if (connectionType === 'dns') {
    chips.push({ label: _('DNS'), tone: 'info' });

    const dnsServer = asString(section.dns_server);
    const poolCount = asStringList(section.dns_pool_server).length;
    if (dnsServer) {
      chips.push({
        label:
          poolCount > 0
            ? `DNS: ${dnsServer} (+${poolCount})`
            : `DNS: ${dnsServer}`,
        tone: 'neutral',
      });
    }

    const dnsDetour = asString(section.dns_detour_section);
    if (dnsDetour) {
      chips.push({ label: fmt(_('via %s'), dnsDetour), tone: 'info' });
    }
  }

  if (
    (connectionType === 'proxy' || connectionType === 'vpn') &&
    asString(section.global_proxy) === '1'
  ) {
    chips.push({ label: _('Global proxy'), tone: 'accent' });
  }

  if (
    (connectionType === 'proxy' || connectionType === 'vpn') &&
    asString(section.mixed_proxy_enabled) === '1'
  ) {
    const port = asString(section.mixed_proxy_port) || '2080';
    chips.push({
      label: fmt(_('Mixed proxy :%s'), port),
      tone: 'info',
    });
  }

  if (
    connectionType === 'proxy' ||
    connectionType === 'vpn' ||
    connectionType === 'exclusion'
  ) {
    const ownDns = asStringList(section.own_dns_server);
    if (ownDns.length > 0) {
      chips.push({
        label: fmt(_('Custom DNS (%s)'), ownDns.length),
        tone: 'info',
      });
    } else if (
      connectionType === 'vpn' &&
      asString(section.domain_resolver_enabled) === '1' &&
      asString(section.domain_resolver_dns_server)
    ) {
      chips.push({
        label: fmt(
          _('Custom DNS: %s'),
          asString(section.domain_resolver_dns_server),
        ),
        tone: 'info',
      });
    }
  }

  const communityCount = asStringList(section.community_lists).length;
  if (communityCount > 0) {
    chips.push({
      label: fmt(_('Community lists: %s'), communityCount),
      tone: 'neutral',
    });
  }

  if (asString(section.custom_rulesets_enabled) === '1') {
    const customRulesetsCount = asStringList(section.custom_rulesets).length;
    if (customRulesetsCount > 0) {
      chips.push({
        label: fmt(_('Custom rule-sets: %s'), customRulesetsCount),
        tone: 'neutral',
      });
    }
  }

  const domainCount = countUserList(
    asString(section.user_domain_list_type),
    section.user_domains,
    section.user_domains_text,
  );
  if (domainCount > 0) {
    chips.push({
      label: fmt(_('Domains: %s'), domainCount),
      tone: 'neutral',
    });
  }

  const externalDomainLists =
    asStringList(section.local_domain_lists).length +
    asStringList(section.remote_domain_lists).length;
  if (externalDomainLists > 0) {
    chips.push({
      label: fmt(_('Domain lists: %s'), externalDomainLists),
      tone: 'neutral',
    });
  }

  const subnetCount = countUserList(
    asString(section.user_subnet_list_type),
    section.user_subnets,
    section.user_subnets_text,
  );
  if (subnetCount > 0) {
    chips.push({
      label: fmt(_('Subnets: %s'), subnetCount),
      tone: 'neutral',
    });
  }

  const externalSubnetLists =
    asStringList(section.local_subnet_lists).length +
    asStringList(section.remote_subnet_lists).length;
  if (externalSubnetLists > 0) {
    chips.push({
      label: fmt(_('Subnet lists: %s'), externalSubnetLists),
      tone: 'neutral',
    });
  }

  return chips;
}
