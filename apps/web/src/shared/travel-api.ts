import type {
  City, ExpenseInput, GuestPlan, MemberInput, Place, TripAccess, TripHeader, TripInput, TripList, TripView,
} from "../../../../packages/contracts/travel.ts";
import { request, AccountRequestError } from "./account-api.ts";

const trips = "/api/v1/trips";
const tripPath = (id: string) => trips + "/" + encodeURIComponent(id);

function headers(version: string, key?: string): Record<string, string> {
  return key ? { "X-Trip-Version": version, "Idempotency-Key": key } : { "X-Trip-Version": version };
}

export const travelApi = {
  list: () => request<TripList>(trips, "GET"),
  cities: () => request<{ cities: City[] }>("/api/v1/catalog/cities", "GET"),
  create: (input: TripInput, key: string) =>
    request<{ trip: TripHeader; access: TripAccess }>(trips, "POST", input, { "Idempotency-Key": key }),
  read: (id: string) => request<TripView>(tripPath(id), "GET"),
  removeTrip: (id: string, version: string) => request<void>(tripPath(id), "DELETE", undefined, headers(version)),
  places: (id: string) => request<{ places: Place[] }>(tripPath(id) + "/places", "GET"),
  addEntry: (id: string, version: string, input: { placeId: string; date: string }, key: string) =>
    request(tripPath(id) + "/plan/entries", "POST", input, headers(version, key)),
  reorder: (id: string, version: string, date: string, entryIds: string[]) =>
    request(tripPath(id) + "/plan/days/" + date + "/order", "PUT", { entryIds }, headers(version)),
  dropEntry: (id: string, version: string, entry: string) =>
    request(tripPath(id) + "/plan/entries/" + entry, "DELETE", undefined, headers(version)),
  addMember: (id: string, version: string, input: MemberInput) =>
    request(tripPath(id) + "/roster/members", "POST", input, headers(version)),
  dropMember: (id: string, version: string, member: string) =>
    request(tripPath(id) + "/roster/members/" + member, "DELETE", undefined, headers(version)),
  lock: (id: string, version: string, locked: boolean) =>
    request(tripPath(id) + "/roster/lock", "PUT", { locked }, headers(version)),
  leave: (id: string, version: string) =>
    request<void>(tripPath(id) + "/roster/leave", "POST", undefined, headers(version)),
  addExpense: (id: string, version: string, input: ExpenseInput, key: string) =>
    request(tripPath(id) + "/expenses", "POST", input, headers(version, key)),
  editExpense: (id: string, version: string, expense: string, input: ExpenseInput) =>
    request(tripPath(id) + "/expenses/" + expense, "PUT", input, headers(version)),
  dropExpense: (id: string, version: string, expense: string) =>
    request(tripPath(id) + "/expenses/" + expense, "DELETE", undefined, headers(version)),
  shared: (token: string) => request<GuestPlan>("/api/v1/shared/" + encodeURIComponent(token) + "/plan", "GET"),
};

const errors: Record<string, string> = {
  STALE_VERSION: "Поездка изменилась. Обновите данные и повторите действие.",
  IDEMPOTENCY_CONFLICT: "Данные повторного запроса изменились. Начните попытку заново.",
  TRIP_NOT_FOUND: "Поездка недоступна",
  SHARED_PLAN_UNAVAILABLE: "Поездка по этой ссылке недоступна",
  TRIP_HAS_EXPENSES: "Удалите расходы, чтобы удалить поездку",
  ROSTER_LOCKED: "Состав уже подтверждён. Изменить его нельзя",
  ROSTER_UNLOCKED: "Сначала подтвердите состав",
  ACCOUNT_NOT_FOUND: "Подтверждённый аккаунт с этой почтой не найден",
  DUPLICATE_MEMBER: "Это имя уже есть в составе",
  CITY_UNAVAILABLE: "Выберите город с доступным каталогом",
  DATE_ORDER: "Окончание поездки должно быть не раньше начала",
  INVALID_DATE: "Введите корректную дату",
  DAY_OUTSIDE_TRIP: "Выберите день поездки",
  PLACE_UNAVAILABLE: "Выберите опубликованное место из каталога города",
  INVALID_ENTRY_ORDER: "Обновите план и проверьте порядок мест",
  INVALID_AMOUNT: "Введите положительную сумму с точностью до копейки",
  INVALID_SHARES: "Проверьте суммы участников и общий итог",
  EMPTY_SPLIT: "Выберите участников разделения",
  REQUIRED_TITLE: "Введите название расхода",
  REQUIRED_NAME: "Введите имя участника",
  INVALID_MEMBER: "Проверьте выбранных участников",
  CREATOR_REQUIRED: "Это действие доступно создателю поездки",
  CREATOR_PROTECTED: "Создателя нельзя исключить из состава",
  EXPENSE_OWNER_REQUIRED: "Менять или удалять расход может только его плательщик",
  FORBIDDEN: "У вас нет прав на это действие",
  VALIDATION_FAILED: "Проверьте заполненные поля",
};

export function travelFieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof AccountRequestError)) return {};
  return Object.fromEntries(Object.entries(error.fields).map(([field, code]) => [
    field, Object.hasOwn(errors, code) ? errors[code] : "Проверьте значение поля",
  ]));
}

export function travelError(error: unknown, fallback: string) {
  if (!(error instanceof AccountRequestError)) return fallback;
  const fieldCode = Object.values(error.fields).find((code) => Object.hasOwn(errors, code));
  if (fieldCode) return errors[fieldCode];
  return Object.hasOwn(errors, error.code) ? errors[error.code] : fallback;
}

export function redirectOnExpiredSession(error: unknown): boolean {
  if (error instanceof AccountRequestError && error.code === "SESSION_REQUIRED") {
    window.location.replace("/login");
    return true;
  }
  return false;
}
