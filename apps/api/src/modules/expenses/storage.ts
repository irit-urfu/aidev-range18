import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import type { ExpenseInput, ExpenseView, Roster } from "../../../../../packages/contracts/travel.ts";
import { invalid, TravelError } from "../trips/errors.ts";
import { calculateTripSettlement } from "./calculate-trip-settlement.ts";
import { splitExpense } from "./split-expense.ts";

type Queryable = Pick<PoolClient, "query">;

export async function hasExpenses(db: Queryable, tripId: string) {
  const { rows } = await db.query<{ present: boolean }>(
    "SELECT EXISTS(SELECT 1 FROM expenses WHERE trip_id = $1) AS present", [tripId],
  );
  return rows[0].present;
}

export async function readExpenses(db: Queryable, tripId: string, roster: Roster): Promise<ExpenseView> {
  const { rows } = await db.query<{
    id: string; title: string; amountKop: string; payerId: string; memberIds: string[]; exactKop: string[] | null;
  }>(`
    SELECT e.id, e.title, e.amount_kop::text AS "amountKop", e.payer_id AS "payerId",
      array_agg(m.member_id ORDER BY m.member_id) AS "memberIds",
      array_agg(m.exact_kop::text ORDER BY m.member_id) FILTER (WHERE m.exact_kop IS NOT NULL) AS "exactKop"
    FROM expenses e JOIN expense_members m ON m.expense_id = e.id AND m.trip_id = e.trip_id
    WHERE e.trip_id = $1 GROUP BY e.id ORDER BY e.id
  `, [tripId]);
  const rosterMemberIds = roster.members.map(({ id }) => id);
  const snapshot = rows.map((row) => ({
    ...row, amountKop: BigInt(row.amountKop), exactKop: row.exactKop?.map(BigInt),
  }));
  const { balances, transfers } = calculateTripSettlement({ rosterMemberIds, expenses: snapshot });
  return {
    rosterLocked: roster.locked,
    totalKop: snapshot.reduce((sum, expense) => sum + expense.amountKop, 0n).toString(),
    expenses: snapshot.map(({ id, title, payerId, amountKop, memberIds, exactKop }) => ({
      ...(exactKop && { exact: true as const }),
      id, title, payerId, amountKop: amountKop.toString(),
      shares: splitExpense({ amountKop, payerId, memberIds, exactKop, rosterMemberIds })
        .map(({ memberId, shareKop }) => ({ memberId, shareKop: shareKop.toString() })),
    })),
    balances: balances.map(({ memberId, balanceKop }) => ({ memberId, balanceKop: balanceKop.toString() })),
    transfers: transfers.map((transfer) => ({ ...transfer, amountKop: transfer.amountKop.toString() })),
  };
}

async function validateMembers(db: Queryable, tripId: string, memberIds: string[]) {
  const { rowCount } = await db.query("SELECT id FROM members WHERE trip_id = $1 AND id = ANY($2::uuid[])", [tripId, memberIds]);
  if (rowCount !== memberIds.length) invalid("memberIds", "INVALID_MEMBER");
}

async function insertParticipants(db: Queryable, tripId: string, id: string, { memberIds, exactKop }: ExpenseInput) {
  await db.query(`
    INSERT INTO expense_members (trip_id, expense_id, member_id, exact_kop)
    SELECT $1, $2, member_id, share FROM unnest($3::uuid[], $4::numeric[]) AS parts(member_id, share)
  `, [tripId, id, memberIds, exactKop ?? null]);
}

export async function addExpense(db: Queryable, tripId: string, payerId: string, input: ExpenseInput) {
  await validateMembers(db, tripId, input.memberIds);
  const id = randomUUID();
  await db.query("INSERT INTO expenses (id, trip_id, payer_id, title, amount_kop) VALUES ($1, $2, $3, $4, $5)", [
    id, tripId, payerId, input.title, input.amountKop,
  ]);
  await insertParticipants(db, tripId, id, input);
  return { id };
}

export async function requireExpenseOwner(db: Queryable, tripId: string, id: string, payerId: string) {
  const { rows } = await db.query<{ payer_id: string }>("SELECT payer_id FROM expenses WHERE trip_id = $1 AND id = $2", [
    tripId, id,
  ]);
  if (!rows[0]) throw new TravelError(404, "EXPENSE_NOT_FOUND");
  if (rows[0].payer_id !== payerId) throw new TravelError(403, "EXPENSE_OWNER_REQUIRED");
}

export async function updateExpense(db: Queryable, tripId: string, id: string, input: ExpenseInput) {
  await validateMembers(db, tripId, input.memberIds);
  await db.query("UPDATE expenses SET title = $3, amount_kop = $4 WHERE trip_id = $1 AND id = $2", [
    tripId, id, input.title, input.amountKop,
  ]);
  await db.query("DELETE FROM expense_members WHERE trip_id = $1 AND expense_id = $2", [tripId, id]);
  await insertParticipants(db, tripId, id, input);
}

export async function deleteExpense(db: Queryable, tripId: string, id: string) {
  await db.query("DELETE FROM expenses WHERE trip_id = $1 AND id = $2", [tripId, id]);
}
