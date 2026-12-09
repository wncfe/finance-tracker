CREATE TABLE api_credentials (
 id TEXT PRIMARY KEY CHECK(length(id)=32),
 user_id INTEGER NOT NULL REFERENCES users(id),
 label TEXT NOT NULL CHECK(length(label) BETWEEN 1 AND 60),
 token_hash TEXT NOT NULL UNIQUE,
 scope TEXT NOT NULL CHECK(scope='expenses:create'),
 created INTEGER NOT NULL,
 expires INTEGER NOT NULL CHECK(expires>created),
 revoked INTEGER CHECK(revoked IS NULL OR typeof(revoked)='integer')
);
CREATE INDEX api_credentials_user
 ON api_credentials(user_id,scope,expires,revoked);

CREATE TABLE api_expense_receipts (
 user_id INTEGER NOT NULL REFERENCES users(id),
 operation_id TEXT NOT NULL CHECK(length(operation_id) BETWEEN 16 AND 80),
 payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64),
 receipt_id TEXT NOT NULL UNIQUE CHECK(length(receipt_id)=32),
 expense_date TEXT NOT NULL CHECK(length(expense_date)=10),
 amount_minor INTEGER NOT NULL CHECK(typeof(amount_minor)='integer' AND amount_minor BETWEEN 1 AND 10000000000),
 created INTEGER NOT NULL,
 PRIMARY KEY(user_id,operation_id)
);
