/**
 * `scheme://host[:port]` of a URL. (`new URL(url).origin` is "null" for a scheme the URL
 * standard doesn't know, such as the bundled app's zami:.)
 */
export function originOf(url: string): string | null {
  return /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i.exec(url)?.[0]?.toLowerCase() ?? null;
}
