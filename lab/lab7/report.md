# ДЗ 7. Расчёт долей одного расхода в GO Russia

## Почему выбрали расчёт долей

Я дал Codex задание ДЗ 7 и попросил выбрать одну небольшую фичу. Он взял деление одного расхода из блока B-05. Пример уже был в макете. Анна заплатила за обед 4 800 ₽ за троих, и у каждого вышло по 1 600 ₽. Такой расчёт можно проверить без запущенного приложения. [Примеры в макете](../../docs/design.md#тестовые-данные)

Функция `splitExpense` получает сумму в копейках, плательщика, порядок состава и список тех, кто делит расход. По ФТ-55–58 и FR-043–044 она делит сумму поровну и раздаёт оставшиеся копейки так, чтобы сумма долей сошлась до копейки. Если выбранному участнику ничего не досталось, его доля всё равно есть в результате. По ФТ-48 функция проверяет, что сумма положительная и выбран хотя бы один человек. [Требования](../../docs/spec.md#фт-55), [код расчёта](../../apps/api/src/modules/expenses/split-expense.ts)

Форма ввода, права, фиксация состава, сохранение и удаление расходов остались на потом. Общий итог, балансы и переводы тоже за рамками этой работы. Для расчёта хватило серверной функции без HTTP-маршрута, базы и деплоя. Верхняя граница суммы пока не определена. [Границы задачи](../../tasks/T-001.md), [Q-013](../../docs/spec.md#q-013)

## Что уточнили до первого теста

Codex обновил `main` и создал `lab7` от `9e8a927`, где уже было слито ДЗ 6 (PR № 24). Текст задания тоже уже лежал в репозитории. [Задание](task.md)

Перед кодом Codex сверил требования с И-5, И-6, БП-8 и примерами из макета. Уточнили, как делить остаток. Если плательщик участвует в делении, он получает первую лишнюю копейку. Остальные копейки идут по порядку состава с начала списка, плательщика при этом пропускают. Если он платит только за других, первая копейка достаётся первому из выбранных по порядку состава. Доли тоже возвращаются в порядке состава, даже если форма передала выбранных участников в другом порядке. [Спецификация](../../docs/spec.md#фт-55), [сценарии](../../docs/product.md#i-5), [правило БП-8](../../docs/vision.md#bp-8)

Codex записал в архитектуре, откуда функция получит расход и список участников. В API указал, как её вызвать и в каком порядке она сообщает об ошибках. В модели описал входные данные и расчёт. Из ДЗ 6 сохранил TypeScript и формат денег — строки копеек в HTTP и `bigint` внутри расчёта. Для запуска выбрал Node.js 24 и его встроенный `node:test`. Отдельный ADR здесь не понадобился, потому что решение о хранении взяли из ДЗ 6, а тестовый раннер можно заменить. [Архитектура](../../docs/architecture.md#расчёт-долей-одного-расхода), [API](../../docs/api.md#внутренняя-операция-расчёта-долей), [модель](../../docs/data-model.md#вход-и-результат-расчёта-долей)

Сначала выполнили T-000. `npm ci` установил зависимости, а `npm test` отработал с кодом 0 и показал, что тестов пока нет. Документы, конфигурацию и первые 15 примеров сохранили в `ae8f701`. Затем перешли к T-001 — сначала тесты, потом расчёт и ревью. [План](../../docs/tasks.md), [примеры для тестов](../../docs/testing.md)

## Промпты

Основой был текст ДЗ. Дальше тот же Codex работал по двум карточкам. В T-000 нужно было настроить TypeScript и запуск тестов. В T-001 — написать тесты для расчёта, сохранить их первый прогон и только потом реализовать функцию. [T-000](../../tasks/T-000.md), [T-001](../../tasks/T-001.md)

Для ревью Codex получил отдельный промпт в новой сессии. Путь к рабочей папке в цитате сокращён.

> Независимо проверь ДЗ 7 GO Russia из текущего рабочего дерева репозитория <репозиторий>. Используй docs/spec.md (ФТ-55–58 и FR-043–044), docs/product.md (И-5–И-6), docs/design.md (тестовые данные), docs/architecture.md, docs/api.md, docs/data-model.md, docs/testing.md, tasks/T-000.md, tasks/T-001.md, тесты tests/unit/split-expense.test.ts и diff `git diff origin/main -- AGENTS.md docs apps tests tasks package.json package-lock.json tsconfig.json`. Проверь соответствие реализации требованиям и эталонам, приоритет копеек, границы задачи, возможные формальные тесты или подгонку ожиданий под код, и разумные непокрытые случаи. По необходимости запусти `npm run typecheck` и `npm test`. Работай только на чтение, не редактируй файлы и не отправляй изменения. Ответь по-русски с конкретными замечаниями и их приоритетами, либо укажи, что значимых расхождений не нашёл.

## Как упали первые тесты

Первые тесты зафиксировали в коммите `b6bcb57`. На этом шаге функция при вызове выбрасывала `splitExpense is not implemented`. Проверка типов прошла, а все 15 тестов дошли до вызова функции и упали с ожидаемой причиной. Семь тестов расчёта показали временную ошибку напрямую. Ещё восемь ожидали `ExpenseSplitError` и получили сообщение об отсутствии реализации. `npm test` вернул код 1.

<details>
<summary>Вывод npm test до реализации</summary>

В трассировках оставлены пути от корня репозитория.

```text
> test
> node --test --test-reporter=spec

✖ D-01 ФТ-55: делит обед поровну в порядке состава (0.349208ms)
✖ D-02 ФТ-56, ФТ-58: отдаёт остаток плательщику и первому выбранному (0.03425ms)
✖ D-03 ФТ-57: отдаёт копейку первому выбранному без плательщика (0.026667ms)
✖ D-04 ФТ-55–58: сохраняет нулевую долю и приоритет последнего плательщика (0.035334ms)
✖ D-05 ФТ-55: назначает всю сумму единственному выбранному (0.028208ms)
✖ D-06 ФТ-55, ФТ-56: сохраняет копейки выше точности number (0.020042ms)
✖ D-07 ФТ-57–58: распределяет остаток среди выбранных при пропуске в составе (0.024584ms)
✖ E-01 отклоняет нулевую сумму (0.328291ms)
✖ E-02 отклоняет отрицательную сумму (0.066166ms)
✖ E-03 отклоняет дробное значение на границе выполнения (0.079083ms)
✖ E-04 отклоняет пустое разделение (0.3695ms)
✖ E-05 отклоняет повтор ID в составе (0.042958ms)
✖ E-06 отклоняет плательщика вне состава (0.03475ms)
✖ E-07 отклоняет повтор выбранного ID (0.0305ms)
✖ E-08 отклоняет выбранный ID вне состава (0.034667ms)
ℹ tests 15
ℹ suites 0
ℹ pass 0
ℹ fail 15
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 82.671875

✖ failing tests:

test at tests/unit/split-expense.test.ts:61:3
✖ D-01 ФТ-55: делит обед поровну в порядке состава (0.349208ms)
  Error: splitExpense is not implemented
      at splitExpense (./apps/api/src/modules/expenses/split-expense.ts:31:9)
      at TestContext.<anonymous> (./tests/unit/split-expense.test.ts:62:20)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1201:25)
      at Test.start (node:internal/test_runner/test:1096:17)
      at startSubtestAfterBootstrap (node:internal/test_runner/harness:385:17)

test at tests/unit/split-expense.test.ts:61:3
✖ D-02 ФТ-56, ФТ-58: отдаёт остаток плательщику и первому выбранному (0.03425ms)
  Error: splitExpense is not implemented
      at splitExpense (./apps/api/src/modules/expenses/split-expense.ts:31:9)
      at TestContext.<anonymous> (./tests/unit/split-expense.test.ts:62:20)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1201:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:831:18)
      at Test.postRun (node:internal/test_runner/test:1330:19)
      at Test.run (node:internal/test_runner/test:1258:12)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:385:3)

test at tests/unit/split-expense.test.ts:61:3
✖ D-03 ФТ-57: отдаёт копейку первому выбранному без плательщика (0.026667ms)
  Error: splitExpense is not implemented
      at splitExpense (./apps/api/src/modules/expenses/split-expense.ts:31:9)
      at TestContext.<anonymous> (./tests/unit/split-expense.test.ts:62:20)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1201:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:831:18)
      at Test.postRun (node:internal/test_runner/test:1330:19)
      at Test.run (node:internal/test_runner/test:1258:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:831:7)

test at tests/unit/split-expense.test.ts:61:3
✖ D-04 ФТ-55–58: сохраняет нулевую долю и приоритет последнего плательщика (0.035334ms)
  Error: splitExpense is not implemented
      at splitExpense (./apps/api/src/modules/expenses/split-expense.ts:31:9)
      at TestContext.<anonymous> (./tests/unit/split-expense.test.ts:62:20)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1201:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:831:18)
      at Test.postRun (node:internal/test_runner/test:1330:19)
      at Test.run (node:internal/test_runner/test:1258:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:831:7)

test at tests/unit/split-expense.test.ts:61:3
✖ D-05 ФТ-55: назначает всю сумму единственному выбранному (0.028208ms)
  Error: splitExpense is not implemented
      at splitExpense (./apps/api/src/modules/expenses/split-expense.ts:31:9)
      at TestContext.<anonymous> (./tests/unit/split-expense.test.ts:62:20)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1201:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:831:18)
      at Test.postRun (node:internal/test_runner/test:1330:19)
      at Test.run (node:internal/test_runner/test:1258:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:831:7)

test at tests/unit/split-expense.test.ts:61:3
✖ D-06 ФТ-55, ФТ-56: сохраняет копейки выше точности number (0.020042ms)
  Error: splitExpense is not implemented
      at splitExpense (./apps/api/src/modules/expenses/split-expense.ts:31:9)
      at TestContext.<anonymous> (./tests/unit/split-expense.test.ts:62:20)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1201:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:831:18)
      at Test.postRun (node:internal/test_runner/test:1330:19)
      at Test.run (node:internal/test_runner/test:1258:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:831:7)

test at tests/unit/split-expense.test.ts:61:3
✖ D-07 ФТ-57–58: распределяет остаток среди выбранных при пропуске в составе (0.024584ms)
  Error: splitExpense is not implemented
      at splitExpense (./apps/api/src/modules/expenses/split-expense.ts:31:9)
      at TestContext.<anonymous> (./tests/unit/split-expense.test.ts:62:20)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1201:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:831:18)
      at Test.postRun (node:internal/test_runner/test:1330:19)
      at Test.run (node:internal/test_runner/test:1258:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:831:7)

test at tests/unit/split-expense.test.ts:104:3
✖ E-01 отклоняет нулевую сумму (0.328291ms)
  AssertionError [ERR_ASSERTION]: Expected ExpenseSplitError, got Error: splitExpense is not implemented
      at Object.<anonymous> (./tests/unit/split-expense.test.ts:106:14)
      at expectedException (node:assert:578:17)
      at expectsError (node:assert:703:21)
      at strict.throws (node:assert:759:3)
      at TestContext.<anonymous> (./tests/unit/split-expense.test.ts:105:12)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1201:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:831:18)
      at Test.postRun (node:internal/test_runner/test:1330:19)
      at Test.run (node:internal/test_runner/test:1258:12) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: false,
    expected: true,
    operator: '==',
    diff: 'simple'
  }

test at tests/unit/split-expense.test.ts:104:3
✖ E-02 отклоняет отрицательную сумму (0.066166ms)
  AssertionError [ERR_ASSERTION]: Expected ExpenseSplitError, got Error: splitExpense is not implemented
      at Object.<anonymous> (./tests/unit/split-expense.test.ts:106:14)
      at expectedException (node:assert:578:17)
      at expectsError (node:assert:703:21)
      at strict.throws (node:assert:759:3)
      at TestContext.<anonymous> (./tests/unit/split-expense.test.ts:105:12)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1201:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:831:18)
      at Test.postRun (node:internal/test_runner/test:1330:19)
      at Test.run (node:internal/test_runner/test:1258:12) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: false,
    expected: true,
    operator: '==',
    diff: 'simple'
  }

test at tests/unit/split-expense.test.ts:104:3
✖ E-03 отклоняет дробное значение на границе выполнения (0.079083ms)
  AssertionError [ERR_ASSERTION]: Expected ExpenseSplitError, got Error: splitExpense is not implemented
      at Object.<anonymous> (./tests/unit/split-expense.test.ts:106:14)
      at expectedException (node:assert:578:17)
      at expectsError (node:assert:703:21)
      at strict.throws (node:assert:759:3)
      at TestContext.<anonymous> (./tests/unit/split-expense.test.ts:105:12)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1201:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:831:18)
      at Test.postRun (node:internal/test_runner/test:1330:19)
      at Test.run (node:internal/test_runner/test:1258:12) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: false,
    expected: true,
    operator: '==',
    diff: 'simple'
  }

test at tests/unit/split-expense.test.ts:104:3
✖ E-04 отклоняет пустое разделение (0.3695ms)
  AssertionError [ERR_ASSERTION]: Expected ExpenseSplitError, got Error: splitExpense is not implemented
      at Object.<anonymous> (./tests/unit/split-expense.test.ts:106:14)
      at expectedException (node:assert:578:17)
      at expectsError (node:assert:703:21)
      at strict.throws (node:assert:759:3)
      at TestContext.<anonymous> (./tests/unit/split-expense.test.ts:105:12)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1201:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:831:18)
      at Test.postRun (node:internal/test_runner/test:1330:19)
      at Test.run (node:internal/test_runner/test:1258:12) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: false,
    expected: true,
    operator: '==',
    diff: 'simple'
  }

test at tests/unit/split-expense.test.ts:104:3
✖ E-05 отклоняет повтор ID в составе (0.042958ms)
  AssertionError [ERR_ASSERTION]: Expected ExpenseSplitError, got Error: splitExpense is not implemented
      at Object.<anonymous> (./tests/unit/split-expense.test.ts:106:14)
      at expectedException (node:assert:578:17)
      at expectsError (node:assert:703:21)
      at strict.throws (node:assert:759:3)
      at TestContext.<anonymous> (./tests/unit/split-expense.test.ts:105:12)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1201:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:831:18)
      at Test.postRun (node:internal/test_runner/test:1330:19)
      at Test.run (node:internal/test_runner/test:1258:12) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: false,
    expected: true,
    operator: '==',
    diff: 'simple'
  }

test at tests/unit/split-expense.test.ts:104:3
✖ E-06 отклоняет плательщика вне состава (0.03475ms)
  AssertionError [ERR_ASSERTION]: Expected ExpenseSplitError, got Error: splitExpense is not implemented
      at Object.<anonymous> (./tests/unit/split-expense.test.ts:106:14)
      at expectedException (node:assert:578:17)
      at expectsError (node:assert:703:21)
      at strict.throws (node:assert:759:3)
      at TestContext.<anonymous> (./tests/unit/split-expense.test.ts:105:12)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1201:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:831:18)
      at Test.postRun (node:internal/test_runner/test:1330:19)
      at Test.run (node:internal/test_runner/test:1258:12) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: false,
    expected: true,
    operator: '==',
    diff: 'simple'
  }

test at tests/unit/split-expense.test.ts:104:3
✖ E-07 отклоняет повтор выбранного ID (0.0305ms)
  AssertionError [ERR_ASSERTION]: Expected ExpenseSplitError, got Error: splitExpense is not implemented
      at Object.<anonymous> (./tests/unit/split-expense.test.ts:106:14)
      at expectedException (node:assert:578:17)
      at expectsError (node:assert:703:21)
      at strict.throws (node:assert:759:3)
      at TestContext.<anonymous> (./tests/unit/split-expense.test.ts:105:12)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1201:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:831:18)
      at Test.postRun (node:internal/test_runner/test:1330:19)
      at Test.run (node:internal/test_runner/test:1258:12) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: false,
    expected: true,
    operator: '==',
    diff: 'simple'
  }

test at tests/unit/split-expense.test.ts:104:3
✖ E-08 отклоняет выбранный ID вне состава (0.034667ms)
  AssertionError [ERR_ASSERTION]: Expected ExpenseSplitError, got Error: splitExpense is not implemented
      at Object.<anonymous> (./tests/unit/split-expense.test.ts:106:14)
      at expectedException (node:assert:578:17)
      at expectsError (node:assert:703:21)
      at strict.throws (node:assert:759:3)
      at TestContext.<anonymous> (./tests/unit/split-expense.test.ts:105:12)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1201:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:831:18)
      at Test.postRun (node:internal/test_runner/test:1330:19)
      at Test.run (node:internal/test_runner/test:1258:12) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: false,
    expected: true,
    operator: '==',
    diff: 'simple'
  }
```

</details>

## Что нашлось на ревью

В новой сессии Codex сверил тесты с требованиями и макетом. Проверка типов и 15 тестов прошли, а с временной функцией из `b6bcb57` все 15 снова упали. Ревьюер ещё сверил расчёт на 22 184 вариантах. Он перебрал составы до семи человек, все непустые группы выбранных, каждого возможного плательщика и суммы от одной копейки до `2N + 2`, где `N` — размер состава. Расчёт везде совпал с ожидаемым.

Пробел нашёлся в тестах. Ревьюер специально подставил версию, в которой первый участник мог получить обе лишние копейки, если он ещё и плательщик. Исходные 15 тестов это пропустили. Codex добавил D-08 и повторил эксперимент в отдельной копии. Теперь тест ловит ошибку и показывает `[2, 0, 0]` вместо `[1, 1, 0]`.

Ещё ревьюер заметил, что в API указан порядок ошибок, а тесты передавали по одному неверному полю. Добавили E-09–E-12 с двумя ошибками во входных данных. Например, если сумма нулевая и никто не выбран, функция сначала сообщает про сумму. [Модульные тесты](../../tests/unit/split-expense.test.ts), [описание проверок](../../docs/testing.md)

## Итоговый запуск

После ревью Codex запустил `npm ci && npm run typecheck && npm test` на Node.js 24.15.0 и npm 11.12.1. Проверка типов и все 20 тестов прошли. Команда завершилась с кодом 0.

```text
added 3 packages in 348ms

> typecheck
> tsc --noEmit


> test
> node --test --test-reporter=spec

✔ D-01 ФТ-55: делит обед поровну в порядке состава (0.705084ms)
✔ D-02 ФТ-56, ФТ-58: отдаёт остаток плательщику и первому выбранному (0.06375ms)
✔ D-03 ФТ-57: отдаёт копейку первому выбранному без плательщика (0.054208ms)
✔ D-04 ФТ-55–58: сохраняет нулевую долю и приоритет последнего плательщика (0.050708ms)
✔ D-05 ФТ-55: назначает всю сумму единственному выбранному (0.044042ms)
✔ D-06 ФТ-55, ФТ-56: сохраняет копейки выше точности number (0.041917ms)
✔ D-07 ФТ-57–58: распределяет остаток среди выбранных при пропуске в составе (0.405791ms)
✔ D-08 ФТ-56, ФТ-58: первый плательщик получает одну дополнительную копейку (0.038667ms)
✔ E-01 отклоняет нулевую сумму (0.193042ms)
✔ E-02 отклоняет отрицательную сумму (0.072708ms)
✔ E-03 отклоняет дробное значение на границе выполнения (0.048417ms)
✔ E-04 отклоняет пустое разделение (0.032334ms)
✔ E-05 отклоняет повтор ID в составе (0.06025ms)
✔ E-06 отклоняет плательщика вне состава (0.044875ms)
✔ E-07 отклоняет повтор выбранного ID (0.042166ms)
✔ E-08 отклоняет выбранный ID вне состава (0.032958ms)
✔ E-09 сообщает о неверной сумме раньше пустого разделения (0.049792ms)
✔ E-10 сообщает о пустом разделении раньше повтора в составе (0.0465ms)
✔ E-11 сообщает о повторе в составе раньше отсутствия плательщика (0.039ms)
✔ E-12 сообщает об отсутствии плательщика раньше ошибки выбора (0.029708ms)
ℹ tests 20
ℹ suites 0
ℹ pass 20
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 84.656375
```

## Сбои и отступления

- Сначала песочница не дала обновить `main` и создать ветку из-за запрета записи в `.git`. После разрешения обе команды отработали.
- Проверить PR № 14 по сети не получилось. Песочница заблокировала DNS, а повторный запрос не получил разрешения. Codex проверил, что задание есть в истории `main`. Статус самого PR остался неизвестным.
- Codex попробовал удалить и тут же добавить `docs/tasks.md` одним патчем. Инструмент такую правку отклонил, поэтому файл обновили обычной записью.
- При создании `package-lock.json` npm не нашёл часть метаданных в локальном кеше, а повтор через сеть завис. Codex взял версии и хеши из архивов публичного npm-реестра, которые уже были в кеше. Два запуска `npm ci` прошли.
- Запросы на итоговый коммит и отправку ветки отклонили. Реализация и отчёт пока лежат в рабочей копии `lab7`. PR на GitHub не открыт.

## Время и расход

13 декабря от проверки репозитория до последнего прогона прошло около 20 минут (15:58–16:17 по Екатеринбургу). Сюда вошло ревью и ожидание инструментов. Codex не показал, сколько токенов или нейрокредитов ушло на работу.
