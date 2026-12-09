import { createHash, randomBytes } from "node:crypto";
import { apply, todayAt } from "./budget.mjs";
import { financeWrites, loadFinance } from "./finance-store.mjs";
import "../web/expense-parser.js";
import "../web/expense-history.js";

const hash = (value) => createHash("sha256").update(value).digest("hex");
const reply = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });
class InputError extends Error {}
const check = (ok, message) => {
  if (!ok) throw new InputError(message);
};

function receipt(row) {
  return {
    status: "recorded",
    receiptId: row.receipt_id,
    date: row.expense_date,
    amountMinor: row.amount_minor,
    currency: "RUB",
  };
}

async function existingReceipt(db, userId, operationId, payloadHash) {
  const row = await db
    .prepare(
      "SELECT payload_hash,receipt_id,expense_date,amount_minor FROM api_expense_receipts WHERE user_id=? AND operation_id=?",
    )
    .bind(userId, operationId)
    .first();
  if (!row) return null;
  if (row.payload_hash !== payloadHash)
    return reply(409, {
      error: "Idempotency-Key уже использован с другим текстом",
    });
  return reply(200, receipt(row));
}

export async function expenseApi(request, db) {
  if (request.method !== "POST" && request.method !== "HEAD")
    return reply(
      405,
      { error: "Метод не поддерживается" },
      { Allow: "HEAD, POST" },
    );
  const head = request.method === "HEAD";
  if (
    !head &&
    request.headers.get("Content-Type")?.split(";")[0] !== "application/json"
  )
    return reply(415, { error: "Ожидается JSON" });
  const empty = (status) =>
    new Response(null, {
      status,
      headers: {
        "Cache-Control": "no-store",
        ...(status === 401
          ? { "WWW-Authenticate": 'Bearer realm="finance-tracker"' }
          : {}),
      },
    });

  const authorization = request.headers.get("Authorization") || "",
    token = authorization.match(/^Bearer (fta_[A-Za-z0-9_-]{43})$/)?.[1];
  if (!token)
    return head
      ? empty(401)
      : reply(
          401,
          { error: "Недействительный доступ" },
          { "WWW-Authenticate": 'Bearer realm="finance-tracker"' },
        );
  const now = Math.floor(Date.now() / 1000),
    credential = await db
      .prepare(
        "SELECT user_id FROM api_credentials WHERE token_hash=? AND scope='expenses:create' AND revoked IS NULL AND expires>?",
      )
      .bind(hash(token), now)
      .first();
  if (!credential)
    return head
      ? empty(401)
      : reply(
          401,
          { error: "Недействительный доступ" },
          {
            "WWW-Authenticate":
              'Bearer realm="finance-tracker", error="invalid_token"',
          },
        );

  if (head) return empty(204);

  const operationId = request.headers.get("Idempotency-Key") || "";
  if (!/^[A-Za-z0-9-]{16,80}$/.test(operationId))
    return reply(400, { error: "Укажите корректный Idempotency-Key" });

  const contentLength = Number(request.headers.get("Content-Length") || 0);
  if (contentLength > 8000)
    return reply(413, { error: "Слишком большой запрос" });
  const body = await request.text();
  if (body.length > 8000)
    return reply(413, { error: "Слишком большой запрос" });

  let data;
  try {
    data = JSON.parse(body);
  } catch {
    return reply(400, { error: "Некорректный JSON" });
  }
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    Object.keys(data).length !== 1 ||
    Object.keys(data)[0] !== "text" ||
    typeof data.text !== "string" ||
    data.text.trim().length === 0 ||
    data.text.length > 4000
  )
    return reply(400, {
      error: "Передайте текст одного расхода длиной от 1 до 4000 символов",
    });

  const payloadHash = hash(data.text);
  try {
    const replay = await existingReceipt(
      db,
      credential.user_id,
      operationId,
      payloadHash,
    );
    if (replay) return replay;

    const serverToday = todayAt();
    for (let attempt = 0; attempt < 3; attempt++) {
      const snapshot = await loadFinance(db, credential.user_id),
        parsed = globalThis.ExpenseParser.parse(data.text, {
          today: new Date(serverToday + "T12:00:00Z"),
          history: Object.values(snapshot.state.months).flatMap(
            (month) => month.expenses,
          ),
        });
      check(parsed.length === 1, "Передайте ровно один расход");
      const row = parsed[0];
      check(
        Number.isSafeInteger(row.amount) && row.amount > 0,
        "Уточните сумму расхода",
      );
      check(
        typeof row.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.date),
        "Уточните дату расхода",
      );
      check(
        !row.issues?.length,
        "Уточните неоднозначную сумму, дату или назначение расхода",
      );
      const note = String(row.note || "").trim();
      check(note.length > 0 && note.length <= 200, "Уточните описание расхода");

      let after;
      try {
        after = apply(
          snapshot.state,
          {
            type: "expenses",
            items: [
              {
                date: row.date,
                amount: row.amount,
                category: row.category || "Другое",
                note,
              },
            ],
          },
          serverToday,
        );
      } catch (error) {
        return reply(400, { error: error.message });
      }

      const priorIds = new Set(
        Object.values(snapshot.state.months).flatMap((month) =>
          month.expenses.map((expense) => expense.id),
        ),
      );
      const added = Object.values(after.months)
        .flatMap((month) => month.expenses)
        .find((expense) => !priorIds.has(expense.id));
      check(added, "Не удалось подготовить расход");
      const receiptId = randomBytes(16).toString("hex"),
        mutation = randomBytes(24).toString("hex"),
        statements = [
          db
            .prepare(
              "UPDATE users SET revision=revision+1,mutation_token=? WHERE id=? AND revision=? AND NOT EXISTS(SELECT 1 FROM api_expense_receipts WHERE user_id=? AND operation_id=?)",
            )
            .bind(
              mutation,
              credential.user_id,
              snapshot.revision,
              credential.user_id,
              operationId,
            ),
          ...financeWrites(
            db,
            credential.user_id,
            snapshot.state,
            after,
            mutation,
          ),
          db
            .prepare(
              "INSERT INTO api_expense_receipts(user_id,operation_id,payload_hash,receipt_id,expense_date,amount_minor,created) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM users WHERE id=? AND mutation_token=?)",
            )
            .bind(
              credential.user_id,
              operationId,
              payloadHash,
              receiptId,
              added.date,
              added.amount,
              now,
              credential.user_id,
              mutation,
            ),
          db
            .prepare(
              "UPDATE users SET mutation_token=NULL WHERE id=? AND mutation_token=?",
            )
            .bind(credential.user_id, mutation),
        ],
        results = await db.batch(statements);

      if (results[0].meta.changes === 1) {
        const stored = await db
          .prepare(
            "SELECT receipt_id,expense_date,amount_minor FROM api_expense_receipts WHERE user_id=? AND operation_id=?",
          )
          .bind(credential.user_id, operationId)
          .first();
        if (stored) return reply(201, receipt(stored));
        return reply(500, { error: "Не удалось подтвердить сохранение" });
      }
      const raced = await existingReceipt(
        db,
        credential.user_id,
        operationId,
        payloadHash,
      );
      if (raced) return raced;
    }
    return reply(409, {
      error:
        "Данные меняются. Повторите тот же запрос с тем же Idempotency-Key",
    });
  } catch (error) {
    if (error instanceof InputError)
      return reply(400, { error: error.message });
    if (error instanceof SyntaxError)
      return reply(400, { error: "Некорректный запрос" });
    return reply(500, { error: "Не удалось сохранить расход" });
  }
}
