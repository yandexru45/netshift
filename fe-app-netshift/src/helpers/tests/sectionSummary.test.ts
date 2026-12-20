import { describe, expect, it } from 'vitest';
import { buildSectionSummaryChips } from '../sectionSummary';

describe('buildSectionSummaryChips', () => {
  it('builds chips for a fully featured proxy section', () => {
    const chips = buildSectionSummaryChips({
      '.name': 'main',
      disabled: '1',
      connection_type: 'proxy',
      proxy_config_type: 'subscription',
      outbound_detour_section: 'entry',
      failover_direct: '1',
      priority_mode: '1',
      global_proxy: '1',
      mixed_proxy_enabled: '1',
      mixed_proxy_port: '2081',
      own_dns_server: ['doh://1.1.1.1/dns-query', 'udp://8.8.8.8'],
      community_lists: ['youtube', 'discord'],
      user_domain_list_type: 'text',
      user_domains_text: '// comment\nexample.com, test.org\nfoo.bar',
      user_subnet_list_type: 'dynamic',
      user_subnets: ['10.0.0.0/8'],
    });

    expect(chips.map((c) => c.label)).toEqual([
      'Disabled',
      'Proxy · Subscription',
      'via entry',
      'Failover direct',
      'Priority',
      'Global proxy',
      'Mixed proxy :2081',
      'Custom DNS (2)',
      'Community lists: 2',
      'Domains: 3',
      'Subnets: 1',
    ]);
  });

  it('ignores user_domains when user_domain_list_type is disabled', () => {
    const chips = buildSectionSummaryChips({
      connection_type: 'proxy',
      proxy_config_type: 'url',
      user_domain_list_type: 'disabled',
      user_domains: ['example.com'],
      user_domains_text: 'test.org',
      user_subnet_list_type: 'disabled',
      user_subnets: ['1.2.3.0/24'],
    });

    expect(chips.map((c) => c.label)).toEqual(['Proxy · URL']);
  });

  it('shows Custom rule-sets chip only when custom_rulesets_enabled is 1 and URLs are present', () => {
    const enabled = buildSectionSummaryChips({
      connection_type: 'proxy',
      proxy_config_type: 'url',
      custom_rulesets_enabled: '1',
      custom_rulesets: [
        'https://raw.githubusercontent.com/legiz-ru/sb-rule-sets/main/ru-bundle.srs',
        'https://raw.githubusercontent.com/Dushnilin/tachyon-lists/main/release/sing-box/telegram.srs',
      ],
    });
    expect(enabled.map((c) => c.label)).toEqual([
      'Proxy · URL',
      'Custom rule-sets: 2',
    ]);

    const disabled = buildSectionSummaryChips({
      connection_type: 'proxy',
      proxy_config_type: 'url',
      custom_rulesets_enabled: '0',
      custom_rulesets: [
        'https://raw.githubusercontent.com/legiz-ru/sb-rule-sets/main/ru-bundle.srs',
      ],
    });
    expect(disabled.map((c) => c.label)).toEqual(['Proxy · URL']);

    const enabledEmpty = buildSectionSummaryChips({
      connection_type: 'proxy',
      proxy_config_type: 'url',
      custom_rulesets_enabled: '1',
      custom_rulesets: [],
    });
    expect(enabledEmpty.map((c) => c.label)).toEqual(['Proxy · URL']);
  });

  it('builds chips for VPN, Exclusion, Block, and DNS sections', () => {
    const vpnChips = buildSectionSummaryChips({
      connection_type: 'vpn',
      interface: 'awg0',
      domain_resolver_enabled: '1',
      domain_resolver_dns_server: '1.1.1.1',
      mixed_proxy_enabled: '1',
    });
    expect(vpnChips.map((c) => c.label)).toEqual([
      'VPN (awg0)',
      'Mixed proxy :2080',
      'Custom DNS: 1.1.1.1',
    ]);

    const exclusionChips = buildSectionSummaryChips({
      connection_type: 'exclusion',
      bypass_singbox: '1',
    });
    expect(exclusionChips.map((c) => c.label)).toEqual([
      'Exclusion',
      'Bypass sing-box',
    ]);

    const blockChips = buildSectionSummaryChips({
      connection_type: 'block',
      remote_domain_lists: ['https://example.com/ads.srs'],
    });
    expect(blockChips.map((c) => c.label)).toEqual([
      'Block',
      'Domain lists: 1',
    ]);

    const dnsChips = buildSectionSummaryChips({
      connection_type: 'dns',
      dns_server: '1.1.1.1',
      dns_pool_server: ['doh://8.8.8.8/dns-query'],
      dns_detour_section: 'main',
    });
    expect(dnsChips.map((c) => c.label)).toEqual([
      'DNS',
      'DNS: 1.1.1.1 (+1)',
      'via main',
    ]);
  });

  it('returns empty array for null/undefined input', () => {
    expect(buildSectionSummaryChips(null)).toEqual([]);
    expect(buildSectionSummaryChips(undefined)).toEqual([]);
  });
});
