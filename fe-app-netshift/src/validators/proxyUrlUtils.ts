/**
 * Strip the optional `#fragment` display name from a proxy URL so whitespace
 * checks only apply to the functional URL part before `#`.
 */
export function stripUrlFragment(url: string): string {
  const hashIndex = url.indexOf('#');

  return hashIndex === -1 ? url : url.slice(0, hashIndex);
}

/**
 * Split a `host[:port]` authority suffix, supporting bracketed IPv6 literals
 * such as `[2001:db8::1]:443` without splitting on the IPv6 colons.
 */
export function splitHostPort(hostPort: string): {
  host: string;
  port: string | undefined;
} {
  if (hostPort.startsWith('[')) {
    const closeIndex = hostPort.indexOf(']');

    if (closeIndex === -1) {
      return { host: '', port: undefined };
    }

    const host = hostPort.slice(0, closeIndex + 1);
    const rest = hostPort.slice(closeIndex + 1);

    if (rest === '') {
      return { host, port: undefined };
    }

    if (rest.startsWith(':')) {
      return { host, port: rest.slice(1) };
    }

    return { host: '', port: undefined };
  }

  const colonIndex = hostPort.indexOf(':');

  if (colonIndex === -1) {
    return { host: hostPort, port: undefined };
  }

  return {
    host: hostPort.slice(0, colonIndex),
    port: hostPort.slice(colonIndex + 1),
  };
}
