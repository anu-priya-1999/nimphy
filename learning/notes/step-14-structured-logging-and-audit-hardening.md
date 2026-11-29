# STEP-014 Learning Notes — Structured Logging and Audit Mapper Hardening

- **Prototype-chain safety:** Using `in` on a plain object registry (`event.action in AUDIT_ACTION_REGISTRY`) matches `toString`, `constructor`, and `valueOf`. Always use `Object.hasOwn(registry, key)` for allow-list lookups.
- **Regex ordering in redaction:** Redact full URIs (`postgresql://user:pass@host`) and HTTP header lines (`Authorization: Bearer ...`) before generic email or key-value patterns so structured credentials are scrubbed cleanly without partial leaks.
- **Query string boundary in key-value regex:** Unquoted key-value patterns must stop at `&` (`[^\s;,&]+`) so URL query parameters like `?token=secret&caseId=123` redact only the secret value and preserve non-sensitive parameters.
- **Fetch `Headers` in tests:** `new Request(..., { headers })` in Node/undici throws `TypeError` on `\r\n` header values; testing CRLF injection at the handler boundary requires a request-like stub with a custom `headers.get()`.
