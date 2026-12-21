import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateTripSettlement } from "../../apps/api/src/modules/expenses/calculate-trip-settlement.ts";
import { splitExpense } from "../../apps/api/src/modules/expenses/split-expense.ts";

test("НФТ-21–22: 1 000 наборов, 2–20 участников, точные доли и полное погашение", () => {
  for (let sample = 0; sample < 1000; sample++) {
    const rosterMemberIds = Array.from({ length: 2 + sample % 19 }, (_, index) => "member-" + index);
    const expenses = Array.from({ length: 2 + sample % 4 }, (_, index) => ({
      amountKop: BigInt((sample + 1) * 991 + index * 137 + 1),
      payerId: rosterMemberIds[(sample + index) % rosterMemberIds.length],
      memberIds: rosterMemberIds.filter((_, position) => (sample + index + position) % 3 !== 0),
    }));

    for (const expense of expenses) {
      const shares = splitExpense({ ...expense, rosterMemberIds });
      assert.equal(shares.reduce((sum, share) => sum + share.shareKop, 0n), expense.amountKop,
        "Набор " + sample + " сохраняет сумму расхода");
    }

    const { balances, transfers } = calculateTripSettlement({ rosterMemberIds, expenses });
    const remaining = new Map(balances.map(({ memberId, balanceKop }) => [memberId, balanceKop]));
    for (const { fromMemberId, toMemberId, amountKop } of transfers) {
      assert.ok(amountKop > 0n);
      remaining.set(fromMemberId, remaining.get(fromMemberId)! + amountKop);
      remaining.set(toMemberId, remaining.get(toMemberId)! - amountKop);
    }
    assert.ok([...remaining.values()].every((balance) => balance === 0n), "Набор " + sample + " погашает долги");
  }
});
