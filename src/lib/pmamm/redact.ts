/**
 * Redact RPC URLs before they reach an API response.
 *
 * OrbitFlare-style endpoints may carry the key in the query string or in a
 * path segment, so both are stripped. The host is kept for debugging.
 */
export function redactRpcSecrets(input: unknown): string {
  const message =
    input instanceof Error
      ? input.message
      : typeof input === "string"
        ? input
        : JSON.stringify(input);
  return String(message)
    .replace(/api[_-]?key=[^&\s"']+/gi, "api_key=[redacted]")
    .replace(/https?:\/\/[^\s"']+/gi, (raw) => {
      try {
        const url = new URL(raw);
        return `${url.protocol}//${url.host}/[redacted]`;
      } catch {
        return "[redacted-url]";
      }
    })
    .slice(0, 500);
}
