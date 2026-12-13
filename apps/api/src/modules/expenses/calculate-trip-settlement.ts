import { splitExpense, type SplitExpenseInput } from "./split-expense.ts";

export interface TripSettlementInput {
  readonly rosterMemberIds: readonly string[];
  readonly expenses: readonly Omit<SplitExpenseInput, "rosterMemberIds">[];
}

interface MemberBalance {
  memberId: string;
  balanceKop: bigint;
}

interface SuggestedTransfer {
  fromMemberId: string;
  toMemberId: string;
  amountKop: bigint;
}

export interface TripSettlement {
  balances: MemberBalance[];
  transfers: SuggestedTransfer[];
}

export function calculateTripSettlement({
  rosterMemberIds,
  expenses,
}: TripSettlementInput): TripSettlement {
  const balancesByMember = new Map<string, bigint>();

  for (const expense of expenses) {
    const shares = splitExpense({ ...expense, rosterMemberIds });
    const { payerId, amountKop } = expense;
    balancesByMember.set(payerId, (balancesByMember.get(payerId) ?? 0n) + amountKop);

    for (const { memberId, shareKop } of shares) {
      balancesByMember.set(memberId, (balancesByMember.get(memberId) ?? 0n) - shareKop);
    }
  }

  const balances = rosterMemberIds.map((memberId) => ({
    memberId,
    balanceKop: balancesByMember.get(memberId) ?? 0n,
  }));
  return { balances, transfers: suggestTransfers(balances) };
}

function suggestTransfers(balances: readonly MemberBalance[]): SuggestedTransfer[] {
  const debtors: { memberId: string; remainingKop: bigint }[] = [];
  const creditors: typeof debtors = [];
  for (const { memberId, balanceKop } of balances) {
    if (balanceKop < 0n) {
      debtors.push({ memberId, remainingKop: -balanceKop });
    } else if (balanceKop > 0n) {
      creditors.push({ memberId, remainingKop: balanceKop });
    }
  }

  const transfers: SuggestedTransfer[] = [];
  let debtorIndex = 0;
  let creditorIndex = 0;
  while (debtorIndex < debtors.length && creditorIndex < creditors.length) {
    const debtor = debtors[debtorIndex];
    const creditor = creditors[creditorIndex];
    const amountKop = debtor.remainingKop < creditor.remainingKop
      ? debtor.remainingKop
      : creditor.remainingKop;
    transfers.push({ fromMemberId: debtor.memberId, toMemberId: creditor.memberId, amountKop });

    debtor.remainingKop -= amountKop;
    creditor.remainingKop -= amountKop;
    if (debtor.remainingKop === 0n) {
      debtorIndex++;
    }
    if (creditor.remainingKop === 0n) {
      creditorIndex++;
    }
  }

  return transfers;
}
