import type { SplitExpenseInput } from "./split-expense.ts";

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

export function calculateTripSettlement(_input: TripSettlementInput): TripSettlement {
  throw new Error("calculateTripSettlement is not implemented");
}
