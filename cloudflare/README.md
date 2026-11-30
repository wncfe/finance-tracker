# Cloudflare Workers + D1

Рабочий сайт: https://finance-tracker.alekseip2002.workers.dev
База уже создана, ID и аккаунт сохранены в `wrangler.jsonc`. Для этого проекта не повторять создание базы из раздела первого деплоя.

Если в D1 ещё не выполнена миграция `0005_remove_month_transfers.sql`, это однократное обновление старой схемы: используй резервную копию, режим обслуживания и сверку из [ANALYTICS.md](../ANALYTICS.md). Обычные релизы не повторяют миграции, а откат одного Worker после изменения схемы может быть несовместим с D1.

Самостоятельный Worker со статическими файлами, без ChatGPT Sites.
`worker.mjs` использует D1 и совместимый с локальным сервером HTTP API. Scrypt, хеши сессий, Secure/HttpOnly cookies; операции бюджета сохраняются с атомарной проверкой ревизии. Регистрация разрешена только с кодом приглашения из секрета `REGISTRATION_CODE`. Без секрета регистрация закрыта.

## Первый деплой

1. `npx wrangler login` — подтвердить вход в браузере.
2. `npx wrangler whoami` — проверить аккаунт. Если аккаунтов несколько, указать правильный `account_id` в `wrangler.jsonc`.
3. `npx wrangler d1 create finance-tracker` — один раз. Заменить нулевой `database_id` в `wrangler.jsonc` на полученный ID. Не создавать повторно, если БД уже есть.
4. `npx wrangler d1 migrations apply finance-tracker --remote`.
5. `npx wrangler deploy` — публикует приложение с закрытой регистрацией.
6. `npx wrangler secret put REGISTRATION_CODE` — в скрытом приглашении ввести собственный случайный код. Не записывать его в Git.
7. Открыть возвращённый `workers.dev` URL и зарегистрировать свой аккаунт с этим кодом, логином и паролем. Код нужен только для создания аккаунтов. Затем его можно удалить: `npx wrangler secret delete REGISTRATION_CODE`.

Файловый импорт и экспорт удалены. Не публиковать локальную SQLite и тестовые данные.

## Следующие обновления

Сначала объединяй проверенные изменения в `main`, затем выпускай Worker из чистой копии актуального `main`. `wrangler deploy` публикует весь Worker и каталог `web`; развёртывание из старой ветки может заменить более новые функции.

```sh
git switch main
git pull --ff-only
npm ci
npm run test:fast
npm run test:worker
npx playwright install chromium
npm run test:browser-suite
npx wrangler d1 migrations list finance-tracker --remote
npx wrangler deploy --dry-run
npx wrangler deploy
```

Применяй `npx wrangler d1 migrations apply finance-tracker --remote` только если в релизе есть новая миграция и для неё выполнены её резервное копирование и отдельный порядок выпуска. Для обновлений без миграций удалённую D1 не изменяй. На чистом Linux для браузерных тестов может потребоваться `npx playwright install --with-deps chromium`.

## Локальная проверка Worker

Команда `npm run test:worker` применяет миграции к отдельной локальной D1, запускает Wrangler с тестовым кодом приглашения и выполняет API-сценарии. Для неё не нужен production-секрет или отдельный терминал. Тест создаёт аккаунты только в локальной базе; не направляй его на production.

## Если вход завершается UND_ERR_CONNECT_TIMEOUT

Wrangler может не использовать системный прокси Windows автоматически. Если в Windows включён HTTP-прокси `127.0.0.1:10809`, перед командами Wrangler в той же сессии PowerShell задайте:

```powershell
$env:HTTPS_PROXY='http://127.0.0.1:10809'
$env:HTTP_PROXY='http://127.0.0.1:10809'
$env:NO_PROXY='localhost,127.0.0.1,::1'
npx wrangler login
```

Порт должен соответствовать реально работающему прокси. Эти настройки действуют только в текущем терминале и не меняют систему.

Первичный код приглашения хранится в локальном игнорируемом `data/registration-code.txt`. Не коммитить файл. `python tools/set_invitation.py` передаёт этот код в секрет Cloudflare через stdin. После регистрации владельца код можно отключить командой `npx wrangler secret delete REGISTRATION_CODE`; вход существующих пользователей продолжит работать.

После миграции 0003 бюджет хранится в таблицах months, weeks, expenses и categories. JSON state формируется только для API; ограничение документа 1.8 MB удалено. Квитанция, ревизия и изменения строк сохраняются одной транзакцией. Перед переносом старой базы необходимы бэкап и режим обслуживания: [NORMALIZATION.md](../NORMALIZATION.md). Включение режима: `wrangler deploy --var FINANCE_MAINTENANCE:1`; после проверки миграции обычный `wrangler deploy` снимает его. Старый Worker с новой схемой несовместим.

Деплой не считается проверенным, пока не получен URL и не проверены production HTTP-ответы. Проверка реальных iOS/Android остаётся отдельным шагом.

Исторические переходы между схемами описаны в [NORMALIZATION.md](../NORMALIZATION.md) и [ANALYTICS.md](../ANALYTICS.md). Для обычного выпуска проверяй только миграции, которые ещё не применены к нужной базе, и используй инструкцию конкретной миграции.
