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
