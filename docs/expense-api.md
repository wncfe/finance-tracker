# Write-only expense API

This API is a private, write-only building block for a future personal Dot tool. It does not add an MCP transport or install a tool into Dot. The current Dot tool inventory does not contain Finance Tracker; do not treat this API as connected until a supported, owner-only connector has been registered and exercised.

## Credential lifecycle

- Create a credential through the authenticated first-party session at `POST /api/integration-credentials`, with the account password re-entered and an optional label.
- The server derives the account from the HttpOnly session, never from request JSON. Each credential is limited to `expenses:create`, expires after 90 days, and is stored as a SHA-256 hash. The raw bearer value is returned once to the authenticated owner; it is never returned by the list route.
- List only that account's credential metadata with `GET /api/integration-credentials`. Revoke one by ID through `POST /api/integration-credentials/revoke`; IDs are account-scoped and another account receives the same result for an unknown ID.
- A maximum of three active credentials is allowed per account. No credential is created by deployment or migration.
- These API credentials are separate from Android companion tokens. The expense endpoint accepts no session cookie as a substitute for its scoped bearer token.

The one-time credential must be kept in the host's protected connection settings. Never paste it into a chat, tool arguments, issue, source file, or log. The owner must explicitly create and configure it; this PR creates no real credentials.

## Write route

`POST /api/integrations/expenses`

Headers:

- `Authorization: Bearer <scoped credential>`
- `Idempotency-Key: <stable 16–80 character key>`
- `Content-Type: application/json`

Body:

```json
{"text":"2025-12-08 кофе 250"}
```

The existing expense parser must produce exactly one unambiguous expense. It supplies amount, date, category, and note using the same model as the companion parser. Date-only input defaults to the server's Asia/Yekaterinburg date. Explicit historical dates are accepted only when the domain engine finds the week open; future dates and closed weeks are rejected by the existing `apply()` rules. The endpoint does not accept an account ID, category changes, balance/history queries, edits, or deletes.

A first successful write returns only a server receipt:

```json
{"status":"recorded","receiptId":"…","date":"2025-12-08","amountMinor":25000,"currency":"RUB"}
```

The receipt row and expense are committed in one D1 batch under the existing revision/CAS guard. A retry with the same key and exact text returns the same receipt without another expense. Reusing the key with different text returns HTTP 409. Validation and closed-week errors return no receipt. A caller may say an expense was recorded only after receiving this success receipt.

## Dot and ChatGPT connection boundary

The current session has no Finance Tracker tool, and the available tool list does not provide an operation for registering a custom server in this personal Dot. OpenAI's ChatGPT custom MCP setup supports OAuth, no-auth, or mixed OAuth/no-auth and supports streaming HTTP or SSE; write tools require confirmation by default. This API currently uses a scoped bearer credential, so it still needs either a verified Dot host that securely injects a per-user bearer header with explicit write confirmation, or a dedicated OAuth-capable MCP adapter. Do not disable authentication to make setup work.

Until the parent confirms which owner-only integration the personal Dot supports, keep production deployment and real credential creation disabled. After that choice, add and test the adapter through the actual Dot chat, including explicit add command versus discussion, and verify that the assistant reports success only from the receipt.
