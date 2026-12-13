import { parseValueList } from './parseValueList';

export type DomainConflictKind =
  | 'dns_domain_shadowed'
  | 'shadows_dns'
  | 'cross_duplicate'
  | 'cross_shadowed'
  | 'within_duplicate'
  | 'within_redundant';

export interface DomainConflict {
  kind: DomainConflictKind;
  domain: string;
  otherSection?: string;
  otherDomain?: string;
  coveredBy?: string;
}

interface ParsedDomainEntry {
  domain: string;
  exact: boolean;
  display: string;
}

interface SectionDomainSet {
  name: string;
  type: string;
  entries: ParsedDomainEntry[];
}

const TRACKED_SECTION_TYPES = new Set([
  'proxy',
  'vpn',
  'exclusion',
  'block',
  'dns',
]);

const FAKEIP_SHADOWING_TYPES = new Set(['proxy', 'vpn', 'exclusion']);

function fmt(template: string, ...args: Array<string | number>): string {
  let index = 0;

  return template.replace(/%s/g, () => String(args[index++] ?? ''));
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function stripLeadingDots(value: string): string {
  return value.replace(/^\.+/, '');
}

// Mirrors netshift/files/usr/lib/lint.sh (_lint_collect_domain):
// - case-insensitive
// - full:<domain> marks exact host match (does NOT shadow subdomains)
// - keyword:/regex:/regexp:/domain: entries are skipped
// - leading dot is stripped
export function parseDomainEntry(raw: string): ParsedDomainEntry | null {
  const cleaned = raw.split('//')[0].trim().toLowerCase();

  if (!cleaned) {
    return null;
  }

  if (cleaned.startsWith('full:')) {
    const domain = stripLeadingDots(cleaned.slice(5).trim());

    return domain ? { domain, exact: true, display: `full:${domain}` } : null;
  }

  if (
    cleaned.startsWith('keyword:') ||
    cleaned.startsWith('regex:') ||
    cleaned.startsWith('regexp:') ||
    cleaned.startsWith('domain:')
  ) {
    return null;
  }

  const domain = stripLeadingDots(cleaned);

  return domain ? { domain, exact: false, display: domain } : null;
}

export function extractSectionDomains(
  section: Record<string, unknown> | null | undefined,
): ParsedDomainEntry[] {
  if (!section || typeof section !== 'object') {
    return [];
  }

  if (asString(section.disabled) === '1') {
    return [];
  }

  const type = asString(section.connection_type);
  if (!TRACKED_SECTION_TYPES.has(type)) {
    return [];
  }

  const listType = asString(section.user_domain_list_type);
  let tokens: string[];

  if (listType === 'text') {
    const text =
      typeof section.user_domains_text === 'string'
        ? section.user_domains_text
        : '';
    tokens = parseValueList(text);
  } else if (listType === 'dynamic') {
    const raw = section.user_domains;
    const items = Array.isArray(raw) ? raw : raw ? [raw] : [];
    tokens = items
      .map((item) => (typeof item === 'string' ? item : ''))
      .filter(Boolean);
  } else {
    return [];
  }

  const entries: ParsedDomainEntry[] = [];
  for (const token of tokens) {
    const parsed = parseDomainEntry(token);
    if (parsed) {
      entries.push(parsed);
    }
  }

  return entries;
}

function isSubdomainOf(child: string, parent: string): boolean {
  return child.length > parent.length + 1 && child.endsWith(`.${parent}`);
}

// Mirrors lint.sh: exact equality covers the domain, and a non-exact parent
// covers any subdomain (full:example.com does NOT cover sub.example.com).
function entryCovers(
  broad: ParsedDomainEntry,
  narrow: ParsedDomainEntry,
): boolean {
  if (broad.domain === narrow.domain) {
    return true;
  }

  return !broad.exact && isSubdomainOf(narrow.domain, broad.domain);
}

export function findSectionDomainConflicts(
  sections: Array<Record<string, unknown>>,
  targetSectionId: string,
): DomainConflict[] {
  if (!Array.isArray(sections) || !targetSectionId) {
    return [];
  }

  const activeSets: SectionDomainSet[] = [];
  for (const section of sections) {
    if (!section || typeof section !== 'object') {
      continue;
    }

    const name = asString(section['.name']);
    const type = asString(section.connection_type);
    if (
      !name ||
      asString(section.disabled) === '1' ||
      !TRACKED_SECTION_TYPES.has(type)
    ) {
      continue;
    }

    const entries = extractSectionDomains(section);
    if (entries.length > 0) {
      activeSets.push({ name, type, entries });
    }
  }

  const target = activeSets.find((item) => item.name === targetSectionId);
  if (!target) {
    return [];
  }

  const conflicts: DomainConflict[] = [];
  const seen = new Set<string>();
  const pushUnique = (conflict: DomainConflict) => {
    const key = [
      conflict.kind,
      conflict.domain,
      conflict.otherSection ?? '',
      conflict.otherDomain ?? '',
      conflict.coveredBy ?? '',
    ].join('|');

    if (!seen.has(key)) {
      seen.add(key);
      conflicts.push(conflict);
    }
  };

  // 1. Within-section duplicates and redundant subdomains / full: duplicates.
  const exactKeys = new Set<string>();
  for (const entry of target.entries) {
    const exactKey = `${entry.exact ? '=' : ''}${entry.domain}`;
    if (exactKeys.has(exactKey)) {
      pushUnique({ kind: 'within_duplicate', domain: entry.display });
    } else {
      exactKeys.add(exactKey);
    }
  }

  for (let i = 0; i < target.entries.length; i += 1) {
    const child = target.entries[i];

    for (let j = 0; j < target.entries.length; j += 1) {
      if (i === j) {
        continue;
      }

      const parent = target.entries[j];
      if (parent.exact) {
        continue;
      }

      const redundantExact = child.exact && child.domain === parent.domain;
      const redundantSub = isSubdomainOf(child.domain, parent.domain);

      if (redundantExact || redundantSub) {
        pushUnique({
          kind: 'within_redundant',
          domain: child.display,
          coveredBy: parent.display,
        });
        break;
      }
    }
  }

  // 2. Cross-section conflicts (including DNS FakeIP shadowing matching lint.sh).
  for (const other of activeSets) {
    if (other.name === target.name) {
      continue;
    }

    if (target.type === 'dns' && FAKEIP_SHADOWING_TYPES.has(other.type)) {
      for (const dnsEntry of target.entries) {
        const shadower = other.entries.find((otherEntry) =>
          entryCovers(otherEntry, dnsEntry),
        );
        if (shadower) {
          pushUnique({
            kind: 'dns_domain_shadowed',
            domain: dnsEntry.display,
            otherSection: other.name,
            otherDomain: shadower.display,
          });
        }
      }
      continue;
    }

    if (FAKEIP_SHADOWING_TYPES.has(target.type) && other.type === 'dns') {
      for (const dnsEntry of other.entries) {
        const shadower = target.entries.find((myEntry) =>
          entryCovers(myEntry, dnsEntry),
        );
        if (shadower) {
          pushUnique({
            kind: 'shadows_dns',
            domain: dnsEntry.display,
            otherSection: other.name,
            otherDomain: shadower.display,
          });
        }
      }
      continue;
    }

    for (const entry of target.entries) {
      for (const otherEntry of other.entries) {
        if (entry.domain === otherEntry.domain) {
          pushUnique({
            kind: 'cross_duplicate',
            domain: entry.display,
            otherSection: other.name,
            otherDomain: otherEntry.display,
          });
        } else if (
          !otherEntry.exact &&
          isSubdomainOf(entry.domain, otherEntry.domain)
        ) {
          pushUnique({
            kind: 'cross_shadowed',
            domain: entry.display,
            otherSection: other.name,
            otherDomain: otherEntry.display,
          });
        }
      }
    }
  }

  return conflicts;
}

export function formatDomainConflict(conflict: DomainConflict): string {
  switch (conflict.kind) {
    case 'dns_domain_shadowed':
      return fmt(
        _(
          "'%s' is shadowed by section '%s' (FakeIP takes it first, so this DNS section never resolves it)",
        ),
        conflict.domain,
        conflict.otherSection ?? '',
      );
    case 'shadows_dns':
      return fmt(
        _(
          "'%s' shadows DNS section '%s' (FakeIP takes it first, so the DNS section never resolves it)",
        ),
        conflict.domain,
        conflict.otherSection ?? '',
      );
    case 'cross_duplicate':
      return fmt(
        _("'%s' is also listed in section '%s'"),
        conflict.domain,
        conflict.otherSection ?? '',
      );
    case 'cross_shadowed':
      return fmt(
        _("'%s' is covered by '%s' in section '%s'"),
        conflict.domain,
        conflict.otherDomain ?? '',
        conflict.otherSection ?? '',
      );
    case 'within_duplicate':
      return fmt(
        _("'%s' is listed more than once in this section"),
        conflict.domain,
      );
    case 'within_redundant':
      return fmt(
        _("'%s' is redundant because '%s' already covers it"),
        conflict.domain,
        conflict.coveredBy ?? '',
      );
  }
}
