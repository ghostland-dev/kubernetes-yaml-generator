/**
 * Everything the app needs ships from its own origin, so the policy can deny
 * the rest outright: no inline scripts or styles, no third-party hosts, no
 * outgoing requests at all (`connect-src` falls back to `default-src 'none'`).
 *
 * The same policy is delivered twice: as a <meta> tag in the built page, for
 * static hosts that cannot set headers (GitHub Pages), and as a response
 * header by the container image, see `docker/security-headers.conf`. A test
 * keeps the two in step.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

/** Honoured only as a response header, never from a <meta> tag. */
export const HEADER_ONLY_DIRECTIVES = "frame-ancestors 'none'";
