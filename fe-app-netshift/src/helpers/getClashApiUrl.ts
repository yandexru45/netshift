export type ClashUIPreset = 'yacd' | 'metacubexd' | 'miboard' | 'custom';

export interface BuildClashEmbedUrlOptions {
  hostname?: string;
  port?: number;
  preset?: string;
  secret?: string;
  darkTheme?: boolean;
}

export function normalizeClashHost(hostname: string): {
  rawHost: string;
  hostForUrl: string;
} {
  const rawHost =
    hostname.startsWith('[') && hostname.endsWith(']')
      ? hostname.slice(1, -1)
      : hostname;
  const hostForUrl = rawHost.includes(':') ? `[${rawHost}]` : rawHost;

  return { rawHost, hostForUrl };
}

export function getClashWsUrl(): string {
  const { hostForUrl } = normalizeClashHost(window.location.hostname);

  return `ws://${hostForUrl}:9090`;
}

export function getClashUIUrl(): string {
  const { hostForUrl } = normalizeClashHost(window.location.hostname);

  return `http://${hostForUrl}:9090/ui`;
}

export function isClashEmbedMixedContent(
  protocol: string = window.location.protocol,
): boolean {
  return protocol === 'https:';
}

export function buildClashEmbedUrl(
  opts: BuildClashEmbedUrlOptions = {},
): string {
  const hostname = opts.hostname ?? window.location.hostname;
  const port = opts.port ?? 9090;
  const preset = opts.preset ?? 'yacd';
  const secret = opts.secret ?? '';
  const darkTheme = opts.darkTheme ?? false;

  const { rawHost, hostForUrl } = normalizeClashHost(hostname);
  const base = `http://${hostForUrl}:${port}/ui/`;

  const params = new URLSearchParams({
    hostname: rawHost,
    port: String(port),
  });

  switch (preset) {
    case 'metacubexd':
      params.set('http', '1');
      if (secret) params.set('secret', secret);
      return `${base}#/setup?${params.toString()}`;

    case 'yacd':
      params.set('theme', darkTheme ? 'dark' : 'light');
      params.set('title', 'NetShift');
      if (secret) params.set('secret', secret);
      return `${base}?${params.toString()}`;

    case 'miboard':
      params.set('http', '1');
      params.set('label', 'NetShift');
      params.set('disableUpgradeCore', '1');
      params.set('hideMode', '1');
      params.set('disableTunMode', '1');
      if (secret) params.set('secret', secret);
      return `${base}?${params.toString()}`;

    case 'custom':
    default:
      params.set('http', '1');
      if (secret) params.set('secret', secret);
      return `${base}?${params.toString()}#/setup?${params.toString()}`;
  }
}
