import { describe, expect, it } from 'vitest';
import {
  extractSectionDomains,
  findSectionDomainConflicts,
  formatDomainConflict,
  parseDomainEntry,
} from '../domainConflicts';

describe('parseDomainEntry', () => {
  it('mirrors lint.sh normalization and prefixes', () => {
    expect(parseDomainEntry('Example.COM')).toEqual({
      domain: 'example.com',
      exact: false,
      display: 'example.com',
    });
    expect(parseDomainEntry('.example.com')).toEqual({
      domain: 'example.com',
      exact: false,
      display: 'example.com',
    });
    expect(parseDomainEntry('full:Exact.Example.com')).toEqual({
      domain: 'exact.example.com',
      exact: true,
      display: 'full:exact.example.com',
    });
    expect(parseDomainEntry('keyword:ads')).toBeNull();
    expect(parseDomainEntry('regex:^foo')).toBeNull();
    expect(parseDomainEntry('regexp:^bar')).toBeNull();
    expect(parseDomainEntry('domain:foo.com')).toBeNull();
    expect(parseDomainEntry('// comment only')).toBeNull();
  });
});

describe('extractSectionDomains', () => {
  it('skips disabled sections and user_domain_list_type=disabled', () => {
    expect(
      extractSectionDomains({
        '.name': 'a',
        disabled: '1',
        connection_type: 'proxy',
        user_domain_list_type: 'dynamic',
        user_domains: ['example.com'],
      }),
    ).toEqual([]);

    expect(
      extractSectionDomains({
        '.name': 'a',
        disabled: '0',
        connection_type: 'proxy',
        user_domain_list_type: 'disabled',
        user_domains: ['example.com'],
        user_domains_text: 'example.com',
      }),
    ).toEqual([]);
  });

  it('strips // comments in text lists', () => {
    const entries = extractSectionDomains({
      '.name': 'a',
      connection_type: 'proxy',
      user_domain_list_type: 'text',
      user_domains_text:
        '// header comment\nexample.com, sub.test.org // inline\nkeyword:skip regex:^a$',
    });

    expect(entries.map((e) => e.display)).toEqual([
      'example.com',
      'sub.test.org',
    ]);
  });
});

describe('findSectionDomainConflicts', () => {
  it('respects full: prefix — full:example.com does NOT shadow sub.example.com', () => {
    const sections = [
      {
        '.name': 'sec_a',
        connection_type: 'proxy',
        user_domain_list_type: 'dynamic',
        user_domains: ['full:example.com'],
      },
      {
        '.name': 'sec_b',
        connection_type: 'vpn',
        user_domain_list_type: 'dynamic',
        user_domains: ['sub.example.com'],
      },
      {
        '.name': 'sec_dns',
        connection_type: 'dns',
        user_domain_list_type: 'dynamic',
        user_domains: ['sub.example.com'],
      },
    ];

    expect(findSectionDomainConflicts(sections, 'sec_a')).toEqual([]);
    // sec_b (vpn) and sec_dns (dns) DO conflict on sub.example.com,
    // but sec_a (full:example.com) must NOT shadow either one.
    expect(
      findSectionDomainConflicts(sections, 'sec_dns').map((c) => [
        c.kind,
        c.otherSection,
      ]),
    ).toEqual([['dns_domain_shadowed', 'sec_b']]);
  });

  it('detects dns_domain_shadowed and shadows_dns mirroring lint.sh', () => {
    const sections = [
      {
        '.name': 'main',
        connection_type: 'proxy',
        user_domain_list_type: 'dynamic',
        user_domains: ['corp.local'],
      },
      {
        '.name': 'corp_dns',
        connection_type: 'dns',
        user_domain_list_type: 'dynamic',
        user_domains: ['git.corp.local'],
      },
    ];

    const dnsConflicts = findSectionDomainConflicts(sections, 'corp_dns');
    expect(dnsConflicts).toEqual([
      {
        kind: 'dns_domain_shadowed',
        domain: 'git.corp.local',
        otherSection: 'main',
        otherDomain: 'corp.local',
      },
    ]);
    expect(formatDomainConflict(dnsConflicts[0])).toContain('FakeIP');

    const proxyConflicts = findSectionDomainConflicts(sections, 'main');
    expect(proxyConflicts).toEqual([
      {
        kind: 'shadows_dns',
        domain: 'git.corp.local',
        otherSection: 'corp_dns',
        otherDomain: 'corp.local',
      },
    ]);
  });

  it('detects cross-section duplicates and subdomain shadowing across proxy/vpn/exclusion/block', () => {
    const sections = [
      {
        '.name': 'main',
        connection_type: 'proxy',
        user_domain_list_type: 'dynamic',
        user_domains: ['example.com', 'shared.org'],
      },
      {
        '.name': 'direct_exc',
        connection_type: 'exclusion',
        user_domain_list_type: 'dynamic',
        user_domains: ['sub.example.com', 'shared.org'],
      },
      {
        '.name': 'ads_block',
        connection_type: 'block',
        user_domain_list_type: 'dynamic',
        user_domains: ['shared.org'],
      },
      {
        '.name': 'off_sec',
        disabled: '1',
        connection_type: 'proxy',
        user_domain_list_type: 'dynamic',
        user_domains: ['shared.org'],
      },
    ];

    const excConflicts = findSectionDomainConflicts(sections, 'direct_exc');
    expect(excConflicts).toEqual([
      {
        kind: 'cross_shadowed',
        domain: 'sub.example.com',
        otherSection: 'main',
        otherDomain: 'example.com',
      },
      {
        kind: 'cross_duplicate',
        domain: 'shared.org',
        otherSection: 'main',
        otherDomain: 'shared.org',
      },
      {
        kind: 'cross_duplicate',
        domain: 'shared.org',
        otherSection: 'ads_block',
        otherDomain: 'shared.org',
      },
    ]);
  });

  it('detects within-section duplicates and redundant subdomains while honoring full:', () => {
    const sections = [
      {
        '.name': 'main',
        connection_type: 'proxy',
        user_domain_list_type: 'text',
        user_domains_text:
          'example.com\napi.example.com\nfull:example.com\ndup.net\ndup.net\nfull:other.io\nsub.other.io',
      },
    ];

    const conflicts = findSectionDomainConflicts(sections, 'main');
    expect(conflicts).toEqual([
      { kind: 'within_duplicate', domain: 'dup.net' },
      {
        kind: 'within_redundant',
        domain: 'api.example.com',
        coveredBy: 'example.com',
      },
      {
        kind: 'within_redundant',
        domain: 'full:example.com',
        coveredBy: 'example.com',
      },
    ]);

    conflicts.forEach((c) => {
      expect(formatDomainConflict(c).length).toBeGreaterThan(0);
    });
  });
});
