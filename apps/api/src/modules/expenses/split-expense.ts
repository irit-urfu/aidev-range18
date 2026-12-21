export interface SplitExpenseInput {
  readonly amountKop: bigint;
  readonly payerId: string;
  readonly rosterMemberIds: readonly string[];
  readonly exactKop?: readonly bigint[];
  readonly memberIds: readonly string[];
}

export interface ExpenseShare {
  memberId: string;
  shareKop: bigint;
}

export type ExpenseSplitErrorCode =
  | "INVALID_AMOUNT"
  | "INVALID_SHARES"
  | "EMPTY_SPLIT"
  | "INVALID_ROSTER"
  | "INVALID_PAYER"
  | "INVALID_MEMBER";

export class ExpenseSplitError extends Error {
  readonly code: ExpenseSplitErrorCode;

  constructor(code: ExpenseSplitErrorCode) {
    super(code);
    this.name = "ExpenseSplitError";
    this.code = code;
  }
}

export function splitExpense({
  amountKop,
  payerId,
  rosterMemberIds,
  memberIds,
  exactKop,
}: SplitExpenseInput): ExpenseShare[] {
  if (typeof amountKop !== "bigint" || amountKop <= 0n) {
    throw new ExpenseSplitError("INVALID_AMOUNT");
  }
  if (memberIds.length === 0) {
    throw new ExpenseSplitError("EMPTY_SPLIT");
  }

  const rosterIds = new Set(rosterMemberIds);
  if (rosterIds.size !== rosterMemberIds.length) {
    throw new ExpenseSplitError("INVALID_ROSTER");
  }
  if (!rosterIds.has(payerId)) {
    throw new ExpenseSplitError("INVALID_PAYER");
  }

  const selectedIds = new Set(memberIds);
  const orderedSelection = rosterMemberIds.filter((memberId) => selectedIds.has(memberId));
  if (orderedSelection.length !== memberIds.length) {
    throw new ExpenseSplitError("INVALID_MEMBER");
  }

  if (exactKop !== undefined) {
    if (exactKop.length !== memberIds.length ||
        exactKop.some((value) => typeof value !== "bigint" || value <= 0n) ||
        exactKop.reduce((sum, value) => sum + value, 0n) !== amountKop) {
      throw new ExpenseSplitError("INVALID_SHARES");
    }
    const byMember = new Map(memberIds.map((id, i) => [id, exactKop[i]]));
    return orderedSelection.map((memberId) => ({ memberId, shareKop: byMember.get(memberId)! }));
  }

  const participantCount = BigInt(orderedSelection.length);
  const baseShare = amountKop / participantCount;
  let remainder = amountKop % participantCount;
  const payerGetsExtra = remainder > 0n && selectedIds.has(payerId);
  if (payerGetsExtra) {
    remainder -= 1n;
  }

  return orderedSelection.map((memberId) => {
    let shareKop = baseShare;
    if (payerGetsExtra && memberId === payerId) {
      shareKop += 1n;
    } else if (remainder > 0n) {
      shareKop += 1n;
      remainder -= 1n;
    }

    return { memberId, shareKop };
  });
}
