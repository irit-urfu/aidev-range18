# Проверки поиска по городу

## Красный прогон

Тесты P-01–P-04 подготовила отдельная сессия по постановке и HTTP-контракту. Методика 0.6.0 собрала манифест дерева до реализации. В нём один файл `trip-search.spec.ts` с SHA-256 `e8a24ecd653a70f0b9f150c8a59d8a485561e574d1ab094cdda9cb6d0546ca25`. Проверка выполнялась в копии `6f35849` через `checks/test_runner.py`. Стенд использовал Node.js 24.15.0, PostgreSQL 19.0, Chrome 159.0.8154.113 и синтетические данные.

Команды runner выполнил после `npm.cmd ci --offline --no-audit --no-fund` и копирования теста в `tests/e2e/`.

```powershell
npm.cmd run typecheck
npm.cmd run build
npm.cmd run test:e2e -- tests/e2e/trip-search.spec.ts
```

Проверка типов и сборка завершились с кодом `0`. Playwright завершился с кодом `1`. После появления всех трёх подготовленных поездок сценарий поиска остановился на отсутствии поля. Сценарий пустого списка прошёл.

```text
Error: expect(locator).toBeVisible() failed
Locator: getByLabel('Город поездки', { exact: true })
Expected: visible
Error: element(s) not found
1 failed, 1 passed
```

## Итоговый прогон

На `9fc73a0` исходный тест прошёл без изменений. После замечаний ревью тестовая сессия добавила проверку заголовка и дат по выбранному адресу и проверила шесть ширин в состоянии без совпадений. SHA-256 обновлённого файла с окончаниями строк LF — `413031850bc9f864b4e3952f7d44a5d2299cd2dec6de6c4231e3b140d7173c0a`. Повтор через execute-only runner на `6f35849` дал тот же результат `1 failed, 1 passed` с падением на отсутствии поля. При повторе обе версии теста и их манифесты сохранены локально.

Команды выполнялись из корня на [стенде с фикстурами](../../README.md#проверки). `LAB10_BROWSER` выбирает браузер для Playwright. Интеграционный и браузерные прогоны используют локальную PostgreSQL и отдельные схемы.

| Команда | Среда | Результат |
|---|---|---|
| `npm.cmd ci --offline --no-audit --no-fund` | Node.js 24.15.0, npm 11.12.1 | `0`, 119 пакетов |
| `npm.cmd run typecheck` | После уточнения теста | `0` |
| `npm.cmd test` | Повторено независимым рецензентом | `0`, 27 passed |
| `npm.cmd run build` | Vite 8.4.2 | `0` |
| `npm.cmd run test:integration` | PostgreSQL 19.0 | `0`, 25 passed |
| `npm.cmd run test:e2e -- tests/e2e/trip-search.spec.ts` | Chrome 159.0.8154.113, исходные тесты на `9fc73a0` | `0`, 2 passed |
| `npm.cmd run test:e2e` | Chrome 159.0.8154.113, уточнённые тесты | `0`, 10 passed за 27,4 с |
| `npm.cmd run test:e2e` | Firefox 162.0 из Playwright, уточнённые тесты | `0`, 10 passed за 31,2 с |
| `npm.cmd run test:e2e -- --max-failures=1` | WebKit 27.2 из Playwright | `1`, A-10 упал на фокусе в форме регистрации. Тот же сбой повторился на `2a64b48`. |
| `npm.cmd run test:e2e -- tests/e2e/trip-search.spec.ts` | WebKit 27.2 из Playwright, уточнённые тесты | `1`, поиск и очистка выполнены, сценарий остановился при попытке перейти клавишей Tab на ссылку поездки. P-03 прошёл. В отдельной странице WebKit также пропускал обычную ссылку между полями. |

НФТ-18 проверен на 320, 375, 768, 1024, 1440 и 1920 CSS-пикселях с карточками и с пустой выдачей. НФТ-20 проверен по русским подписям и сообщениям в сценариях. Проверка НФТ-19 частичная: выполнены Chrome и Firefox Playwright, обнаружено ограничение фокуса в WebKit на Windows. Safari на macOS и Яндекс Браузер остаются непроверенными.

## Проверки методики 0.6.0

| Команда | Код и результат |
|---|---|
| `python checks/scan_secrets.py <repo> --history` | `1`, шаблоны отметили совпадения, в том числе в установленных пакетах. Вывод содержал только пути, строки и типы. |
| `python checks/run.py start <task>` и `python checks/run.py holes <task>` | `0`, создана папка задачи и выведены карточки. |
| `python checks/run.py next <task> --stage init --repo <repo> --base 5435055` | `1` в первой попытке из-за владельца Git. `0` после указания `safe.directory` только для процесса проверки. |
| `python checks/run.py next <task> --stage after-a --repo <repo> --base 5435055` | `0` для постановки и повторно `0` для регистрации красного коммита с Gitleaks. |
| `python scripts/check_test_tree.py snapshot <tests> <manifest>` и `python scripts/check_test_tree.py check <tests> <manifest>` | `0`, манифест дерева и успешная сверка. |
| `python checks/test_runner.py --repo <копия> --base 6f35849adfafb879ec2bdd9fafa21deded153da6 --tests <tests> --command <команда> --out <evidence.json>` | Два содержательных входа с кодом `1`. Команда красного прогона приведена выше. |
| `python checks/run.py check <task> --stage after-e --repo <repo> --base 5435055` | `1`, шаблонная проверка отметила три присваивания тестовых значений в diff. |
| `gitleaks git <repo> --log-opts "5435055..HEAD" --redact=100 --no-banner` | `0`, утечки в diff не обнаружены. |
| `gitleaks git <repo> --log-opts=--all --redact=100 --no-banner` | `0`, 86 коммитов проверены, утечки не обнаружены. |
| `python checks/run.py next <task> --stage after-e --repo <repo> --base 5435055` | `0` с Gitleaks 8.30.1. |
| `python checks/run.py record-step <task> J <review.md> --repo <repo> --base 5435055` | `0`, записано независимое ревью. |
| `python checks/run.py next <task> --stage package --repo <repo> --base 5435055` | `1` в первой попытке: PowerShell обернул массив результатов в объект. После восстановления массива `0`. |
| `python checks/run.py merge-gate <task> --repo <repo> --base 5435055` | `0`, итоговая машинная проверка пакета. |
