import assert from "node:assert/strict";
import { test } from "node:test";
import { ExpenseSplitError } from "../../apps/api/src/modules/expenses/split-expense.ts";
import {
  calculateTripSettlement,
  type TripSettlementInput,
} from "../../apps/api/src/modules/expenses/calculate-trip-settlement.ts";

const roster = Object.freeze(["anna", "mikhail", "lena"]);

function expense(
  payerId: string,
  amountKop: bigint,
  ...memberIds: string[]
): TripSettlementInput["expenses"][number] {
  return Object.freeze({ payerId, amountKop, memberIds: Object.freeze(memberIds) });
}

function snapshot(
  rosterMemberIds: readonly string[],
  ...expenses: TripSettlementInput["expenses"]
): TripSettlementInput {
  return Object.freeze({ rosterMemberIds, expenses: Object.freeze(expenses) });
}

test("S-01 И-6: рассчитывает балансы и переводы за общий обед", () => {
  const input = snapshot(roster, expense("anna", 480000n, "lena", "mikhail", "anna"));

  assert.deepEqual(calculateTripSettlement(input), {
    balances: [
      { memberId: "anna", balanceKop: 320000n },
      { memberId: "mikhail", balanceKop: -160000n },
      { memberId: "lena", balanceKop: -160000n },
    ],
    transfers: [
      { fromMemberId: "mikhail", toMemberId: "anna", amountKop: 160000n },
      { fromMemberId: "lena", toMemberId: "anna", amountKop: 160000n },
    ],
  });
});

test("S-02: пересчитывает несколько расходов по каждому снимку в порядке состава", () => {
  const members = Object.freeze([...roster, "oleg", "ira"]);
  const mikhailExpense = expense("mikhail", 2n, "lena");
  const cases = [
    {
      expenses: [expense("anna", 5n, "oleg", "lena"), mikhailExpense],
      balances: [5n, 2n, -5n, -2n, 0n],
      transfers: [
        { fromMemberId: "lena", toMemberId: "anna", amountKop: 5n },
        { fromMemberId: "oleg", toMemberId: "mikhail", amountKop: 2n },
      ],
    },
    {
      expenses: [expense("anna", 2n, "oleg", "lena"), mikhailExpense],
      balances: [2n, 2n, -3n, -1n, 0n],
      transfers: [
        { fromMemberId: "lena", toMemberId: "anna", amountKop: 2n },
        { fromMemberId: "lena", toMemberId: "mikhail", amountKop: 1n },
        { fromMemberId: "oleg", toMemberId: "mikhail", amountKop: 1n },
      ],
    },
    {
      expenses: [mikhailExpense],
      balances: [0n, 2n, -2n, 0n, 0n],
      transfers: [{ fromMemberId: "lena", toMemberId: "mikhail", amountKop: 2n }],
    },
  ];

  for (const { expenses, balances, transfers } of cases) {
    assert.deepEqual(calculateTripSettlement(snapshot(members, ...expenses)), {
      balances: members.map((memberId, index) => ({ memberId, balanceKop: balances[index] })),
      transfers,
    });
  }
});

test("S-03: возвращает нулевые балансы без непогашенных долгов", () => {
  assert.deepEqual(calculateTripSettlement(snapshot(Object.freeze([]))), {
    balances: [],
    transfers: [],
  });

  const expected = {
    balances: roster.map((memberId) => ({ memberId, balanceKop: 0n })),
    transfers: [],
  };
  assert.deepEqual(calculateTripSettlement(snapshot(roster)), expected);
  assert.deepEqual(calculateTripSettlement(snapshot(
    roster,
    expense("anna", 5n, "lena"),
    expense("lena", 5n, "anna"),
  )), expected);
});

test("S-04: сохраняет точность копеек за пределами безопасного диапазона number", () => {
  const amountKop = 9007199254740995n;
  const input = snapshot(roster, expense("anna", amountKop, "lena"));

  assert.deepEqual(calculateTripSettlement(input), {
    balances: [
      { memberId: "anna", balanceKop: amountKop },
      { memberId: "mikhail", balanceKop: 0n },
      { memberId: "lena", balanceKop: -amountKop },
    ],
    transfers: [{ fromMemberId: "lena", toMemberId: "anna", amountKop }],
  });
});

test("S-05 НФТ-9 и НФТ-22: результат стабилен, переводы обнуляют каждый баланс", () => {
  const input = snapshot(
    roster,
    expense("anna", 100001n, "lena", "mikhail", "anna"),
    expense("mikhail", 3n, "lena"),
  );
  const firstResult = calculateTripSettlement(input);

  for (let run = 1; run < 1000; run++) {
    assert.deepEqual(calculateTripSettlement(input), firstResult);
  }

  const remaining = new Map(
    firstResult.balances.map(({ memberId, balanceKop }) => [memberId, balanceKop]),
  );
  for (const { fromMemberId, toMemberId, amountKop } of firstResult.transfers) {
    assert.ok(amountKop > 0n);
    const debt = remaining.get(fromMemberId);
    const credit = remaining.get(toMemberId);
    assert.ok(debt !== undefined && debt <= -amountKop);
    assert.ok(credit !== undefined && credit >= amountKop);
    remaining.set(fromMemberId, debt + amountKop);
    remaining.set(toMemberId, credit - amountKop);
  }
  assert.deepEqual([...remaining.values()], [0n, 0n, 0n]);
});

test("S-06: прерывает расчёт, если второй расход ссылается на ID вне состава", () => {
  const input = snapshot(
    roster,
    expense("anna", 7n, "mikhail"),
    expense("lena", 5n, "oleg"),
  );

  assert.throws(() => calculateTripSettlement(input), (error) => {
    assert.ok(error instanceof ExpenseSplitError, `Expected ExpenseSplitError, got ${String(error)}`);
    assert.equal(error.code, "INVALID_MEMBER");
    return true;
  });
});
