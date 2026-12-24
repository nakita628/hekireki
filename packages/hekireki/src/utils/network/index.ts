/**
 * Whether a host name is this machine's own: `localhost` or a name under it, or a loopback address,
 * the IPv6 one with or without its brackets.
 */
export function isLoopbackHostname(hostname: string) {
  const bare = hostname.replace(/^\[(.*)\]$/u, '$1').toLowerCase()
  return (
    bare === 'localhost' || bare.endsWith('.localhost') || bare === '127.0.0.1' || bare === '::1'
  )
}
