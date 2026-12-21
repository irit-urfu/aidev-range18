export interface City { id: string; name: string }
export interface Place { id: string; name: string; description: string }

export interface TripHeader {
  id: string;
  city: City;
  startDate: string;
  endDate: string;
  version: string;
}

export type TripRole = "creator" | "participant";
export interface TripAccess { role: TripRole; memberId: string }
export interface TripList { trips: { trip: TripHeader; role: TripRole }[] }
export interface TripInput { cityId: string; startDate: string; endDate: string }

export interface Member {
  id: string;
  name: string;
  kind: "account" | "named";
  isCreator: boolean;
}

export interface Roster { locked: boolean; members: Member[] }
export type MemberInput = { kind: "account"; email: string } | { kind: "named"; name: string };
export interface PlanEntry { id: string; place: Place }
export interface Plan { days: { date: string; entries: PlanEntry[] }[] }

export interface ExpenseInput { title: string; amountKop: string; memberIds: string[]; exactKop?: string[] }
export interface Expense {
  exact?: true;
  id: string;
  title: string;
  amountKop: string;
  payerId: string;
  shares: { memberId: string; shareKop: string }[];
}

export interface ExpenseView {
  rosterLocked: boolean;
  totalKop: string;
  expenses: Expense[];
  balances: { memberId: string; balanceKop: string }[];
  transfers: { fromMemberId: string; toMemberId: string; amountKop: string }[];
}

export interface TripView {
  trip: TripHeader;
  access: TripAccess;
  plan: Plan;
  roster: Roster;
  expenses: ExpenseView;
}

export interface GuestPlan {
  cityName: string;
  startDate: string;
  endDate: string;
  days: { date: string; places: { name: string }[] }[];
}
