(() => {
  "use strict";
  const el = (id) => document.getElementById(id);
  const dialog = el("integrationPanel");
  const password = el("integrationPassword");
  const secret = el("integrationSecret");
  const reveal = el("integrationSecretSection");
  const feedback = el("integrationFeedback");
  const list = el("integrationKeys");
  let generation = 0;
  let busy = false;
  const date = new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium" });

  function clear() {
    generation++;
    password.value = "";
    secret.value = "";
    secret.type = "password";
    reveal.hidden = true;
    feedback.textContent = "";
    list.replaceChildren();
    busy = false;
    el("integrationCreate").disabled = false;
  }

  async function request(suffix = "", data) {
    const response = await fetch("/api/integration-credentials" + suffix, {
      method: data === undefined ? "GET" : "POST",
      headers: data === undefined ? {} : { "Content-Type": "application/json" },
      body: data === undefined ? undefined : JSON.stringify(data),
      mode: "same-origin",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
    });
    const result = await response.json();
    if (!response.ok) {
      const error = new Error(
        typeof result.error === "string" ? result.error : "Запрос не выполнен",
      );
      error.status = response.status;
      throw error;
    }
    return result;
  }

  function current(epoch) {
    return dialog.open && epoch === generation;
  }

  async function refresh(epoch) {
    const { credentials } = await request();
    if (!current(epoch)) return;
    if (!Array.isArray(credentials))
      throw new Error("Не удалось загрузить список ключей");
    const rows = credentials.map((key) => {
      const row = document.createElement("li");
      const expires = new Date(key.expiresAt);
      const active = !key.revokedAt && expires.getTime() > Date.now();
      row.textContent =
        key.label +
        (active
          ? " · до " + date.format(expires)
          : key.revokedAt
            ? " · отозван"
            : " · истёк");
      if (!active) return row;

      const revoke = document.createElement("button");
      revoke.type = "button";
      revoke.textContent = "Отозвать";
      row.append(" ", revoke);
      revoke.addEventListener("click", () => {
        if (!current(epoch)) return;
        const confirmText = document.createElement("span");
        confirmText.textContent = " Отключить запись этим ключом? ";
        const submit = document.createElement("button");
        submit.type = "button";
        submit.textContent = "Да, отозвать";
        const cancel = document.createElement("button");
        cancel.type = "button";
        cancel.textContent = "Отмена";
        const confirm = document.createElement("span");
        confirm.append(confirmText, submit, " ", cancel);
        revoke.after(confirm);
        revoke.hidden = true;
        submit.focus();
        cancel.onclick = () => {
          confirm.remove();
          revoke.hidden = false;
          revoke.focus();
        };
        submit.onclick = async () => {
          submit.disabled = true;
          cancel.disabled = true;
          try {
            await request("/revoke", { id: key.id });
            if (!current(epoch)) return;
            secret.value = "";
            reveal.hidden = true;
            feedback.textContent = "Доступ по ключу отозван.";
            await refresh(epoch);
          } catch (error) {
            if (!current(epoch)) return;
            feedback.textContent = error.message;
            submit.disabled = false;
            cancel.disabled = false;
          }
        };
      });
      return row;
    });
    list.replaceChildren(...rows);
    if (!rows.length) {
      const empty = document.createElement("li");
      empty.textContent = "Ключей пока нет.";
      list.append(empty);
    }
  }

  el("integrationOpen").onclick = () => {
    clear();
    dialog.showModal();
    const epoch = generation;
    refresh(epoch).catch((error) => {
      if (current(epoch)) feedback.textContent = error.message;
    });
  };
  el("integrationClose").onclick = () => {
    clear();
    dialog.close();
  };
  dialog.addEventListener("cancel", clear);
  dialog.addEventListener("close", () => {
    if (!dialog.open) clear();
  });
  window.addEventListener("pagehide", clear);

  el("integrationForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!dialog.open || busy) return;
    const epoch = generation;
    busy = true;
    el("integrationCreate").disabled = true;
    secret.value = "";
    secret.type = "password";
    reveal.hidden = true;
    feedback.textContent = "";
    const pending = request("", {
      password: password.value,
      label: "Запись из ChatGPT",
    });
    password.value = "";
    try {
      const result = await pending;
      if (!current(epoch)) return;
      if (!/^fta_[A-Za-z0-9_-]{43}$/u.test(result.token ?? "")) {
        throw new Error(
          "Не удалось получить ключ. Проверь список выданных ключей.",
        );
      }
      secret.value = result.token;
      reveal.hidden = false;
      feedback.textContent = "Ключ создан. Скопируй его до закрытия окна.";
      await refresh(epoch);
    } catch (error) {
      if (current(epoch)) feedback.textContent = error.message;
    } finally {
      if (current(epoch)) {
        busy = false;
        el("integrationCreate").disabled = false;
      }
    }
  });

  el("integrationCopy").onclick = async () => {
    if (!dialog.open || !secret.value) return;
    const epoch = generation;
    try {
      await navigator.clipboard.writeText(secret.value);
      if (current(epoch))
        feedback.textContent = "Ключ скопирован. Не вставляй его в чат.";
    } catch {
      if (current(epoch)) {
        secret.type = "text";
        secret.focus();
        secret.select();
        feedback.textContent = "Скопируй выделенный ключ вручную.";
      }
    }
  };
})();
