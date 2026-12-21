import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ExpenseSplitError,
  splitExpense,
  type ExpenseSplitErrorCode,
  type SplitExpenseInput,
} from "../../apps/api/src/modules/expenses/split-expense.ts";

const roster = Object.freeze(["anna", "mikhail", "lena"]);

const validCases: {
  name: string;
  input: Omit<SplitExpenseInput, "rosterMemberIds"> &
    { rosterMemberIds?: readonly string[] };
  expected: readonly (readonly [string, bigint])[];
}[] = [
  {
    name: "D-01 ФТ-55: делит обед поровну в порядке состава",
    input: { amountKop: 480000n, payerId: "anna", memberIds: ["lena", "mikhail", "anna"] },
    expected: [["anna", 160000n], ["mikhail", 160000n], ["lena", 160000n]],
  },
  {
    name: "D-02 ФТ-56, ФТ-58: отдаёт остаток плательщику и первому выбранному",
    input: { amountKop: 100001n, payerId: "mikhail", memberIds: ["lena", "anna", "mikhail"] },
    expected: [["anna", 33334n], ["mikhail", 33334n], ["lena", 33333n]],
  },
  {
    name: "D-03 ФТ-57: отдаёт копейку первому выбранному без плательщика",
    input: { amountKop: 100001n, payerId: "mikhail", memberIds: ["lena", "anna"] },
    expected: [["anna", 50001n], ["lena", 50000n]],
  },
  {
    name: "D-04 ФТ-55–58: сохраняет нулевую долю и приоритет последнего плательщика",
    input: { amountKop: 2n, payerId: "lena", memberIds: ["lena", "mikhail", "anna"] },
    expected: [["anna", 1n], ["mikhail", 0n], ["lena", 1n]],
  },
  {
    name: "D-05 ФТ-55: назначает всю сумму единственному выбранному",
    input: { amountKop: 1n, payerId: "mikhail", memberIds: ["lena"] },
    expected: [["lena", 1n]],
  },
  {
    name: "D-06 ФТ-55, ФТ-56: сохраняет копейки выше точности number",
    input: { amountKop: 9007199254740995n, payerId: "lena", memberIds: ["lena", "anna"] },
    expected: [["anna", 4503599627370497n], ["lena", 4503599627370498n]],
  },
  {
    name: "D-07 ФТ-57–58: распределяет остаток среди выбранных при пропуске в составе",
    input: {
      amountKop: 5n,
      payerId: "mikhail",
      rosterMemberIds: ["anna", "mikhail", "lena", "oleg"],
      memberIds: ["oleg", "lena", "anna"],
    },
    expected: [["anna", 2n], ["lena", 2n], ["oleg", 1n]],
  },
  {
    name: "D-08 ФТ-56, ФТ-58: первый плательщик получает одну дополнительную копейку",
    input: { amountKop: 2n, payerId: "anna", memberIds: ["lena", "mikhail", "anna"] },
    expected: [["anna", 1n], ["mikhail", 1n], ["lena", 0n]],
  },
];

for (const { name, input, expected } of validCases) {
  test(name, () => {
    const shares = splitExpense(Object.freeze({
      ...input,
      rosterMemberIds: Object.freeze(input.rosterMemberIds ?? roster),
      memberIds: Object.freeze(input.memberIds),
    }));

    assert.deepEqual(shares, expected.map(([memberId, shareKop]) => ({ memberId, shareKop })));
    assert.equal(shares.reduce((sum, share) => sum + share.shareKop, 0n), input.amountKop);
  });
}

const validInput: SplitExpenseInput = {
  amountKop: 100n,
  payerId: "anna",
  rosterMemberIds: roster,
  memberIds: ["anna", "mikhail"],
};

const invalidCases: {
  name: string;
  overrides: Partial<SplitExpenseInput>;
  code: ExpenseSplitErrorCode;
}[] = [
  { name: "E-01 отклоняет нулевую сумму", overrides: { amountKop: 0n }, code: "INVALID_AMOUNT" },
  { name: "E-02 отклоняет отрицательную сумму", overrides: { amountKop: -1n }, code: "INVALID_AMOUNT" },
  {
    name: "E-03 отклоняет дробное значение на границе выполнения",
    overrides: { amountKop: 1.5 as unknown as bigint },
    code: "INVALID_AMOUNT",
  },
  { name: "E-04 отклоняет пустое разделение", overrides: { memberIds: [] }, code: "EMPTY_SPLIT" },
  {
    name: "E-05 отклоняет повтор ID в составе",
    overrides: { rosterMemberIds: ["anna", "mikhail", "anna"] },
    code: "INVALID_ROSTER",
  },
  { name: "E-06 отклоняет плательщика вне состава", overrides: { payerId: "oleg" }, code: "INVALID_PAYER" },
  { name: "E-07 отклоняет повтор выбранного ID", overrides: { memberIds: ["anna", "anna"] }, code: "INVALID_MEMBER" },
  { name: "E-08 отклоняет выбранный ID вне состава", overrides: { memberIds: ["anna", "oleg"] }, code: "INVALID_MEMBER" },
  {
    name: "E-09 сообщает о неверной сумме раньше пустого разделения",
    overrides: { amountKop: 0n, memberIds: [] },
    code: "INVALID_AMOUNT",
  },
  {
    name: "E-10 сообщает о пустом разделении раньше повтора в составе",
    overrides: { memberIds: [], rosterMemberIds: ["anna", "anna"] },
    code: "EMPTY_SPLIT",
  },
  {
    name: "E-11 сообщает о повторе в составе раньше отсутствия плательщика",
    overrides: { rosterMemberIds: ["anna", "anna"], payerId: "oleg" },
    code: "INVALID_ROSTER",
  },
  {
    name: "E-12 сообщает об отсутствии плательщика раньше ошибки выбора",
    overrides: { payerId: "oleg", memberIds: ["anna", "oleg"] },
    code: "INVALID_PAYER",
  },
];

for (const { name, overrides, code } of invalidCases) {
  test(name, () => {
    assert.throws(() => splitExpense({ ...validInput, ...overrides }), (error) => {
      assert.ok(error instanceof ExpenseSplitError, `Expected ExpenseSplitError, got ${String(error)}`);
      assert.equal(error.code, code);
      return true;
    });
  });
}

test("Точные доли · порядок состава, копейка и погашение на 1 000 наборах", async () => {
  const { calculateTripSettlement } = await import("../../apps/api/src/modules/expenses/calculate-trip-settlement.ts");
  for (let i = 0; i < 1000; i++) {
    const rosterMemberIds = Array.from({ length: 2 + i % 19 }, (_, j) => String(j));
    const memberIds = rosterMemberIds.slice(i % 2).reverse();
    const exactKop = memberIds.map((_, j) => j === 0 ? 1n : 9007199254740993n + BigInt(i + j));
    const amountKop = exactKop.reduce((a, b) => a + b);
    const input = { amountKop, rosterMemberIds, payerId: "0", memberIds, exactKop };
    const shares = splitExpense(input);
    assert.deepEqual(shares, memberIds.map((memberId, j) => ({ memberId, shareKop: exactKop[j] })).reverse());
    const { balances, transfers } = calculateTripSettlement({ rosterMemberIds, expenses: [input] });
    const rest = new Map(balances.map(({ memberId, balanceKop }) => [memberId, balanceKop]));
    assert.equal(balances.reduce((sum, b) => sum + b.balanceKop, 0n), 0n);
    for (const { fromMemberId, toMemberId, amountKop } of transfers) {
      rest.set(fromMemberId, rest.get(fromMemberId)! + amountKop);
      rest.set(toMemberId, rest.get(toMemberId)! - amountKop);
    }
    assert.ok([...rest.values()].every((value) => value === 0n));
  }
});

test("Точные доли · нельзя потерять копейку или участника", () => {
  for (const exactKop of [[1n, 1n], [3n], [0n, 3n], [-1n, 4n]]) {
    const input = { amountKop: 3n, rosterMemberIds: roster, payerId: "anna", memberIds: ["anna", "lena"], exactKop };
    assert.throws(() => splitExpense(input), { name: "ExpenseSplitError", code: "INVALID_SHARES" });
  }
});
