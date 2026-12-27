import { useEffect, useRef, useState } from "react";
import type { TripView } from "../../../../../packages/contracts/travel.ts";
import { AccountRequestError } from "../../shared/account-api.ts";
import { redirectOnExpiredSession, travelApi, travelError, travelFieldErrors } from "../../shared/travel-api.ts";
import { ConfirmDialog } from "./confirm-dialog.tsx";
import { ExpensesPanel } from "./expenses-panel.tsx";
import { dateLabel } from "./helpers.ts";
import { PlanPanel } from "./plan-panel.tsx";
import { RosterPanel } from "./roster-panel.tsx";

const tabs = { plan: "План", roster: "Участники", expenses: "Расходы" } as const;
type Tab = keyof typeof tabs;
const tabIds: Tab[] = ["plan", "roster", "expenses"];
const tabFields = { plan: ["date", "placeId"], roster: ["name", "email"], expenses: ["title", "amountKop", "memberIds"] };

interface TripProblem {
  message: string;
  fields: Record<string, string>;
  retryRead: boolean;
  saved?: boolean;
}

function initialTab(): Tab {
  const selected = new URLSearchParams(location.search).get("tab");
  return selected === "roster" || selected === "expenses" ? selected : "plan";
}

export type TripAction =
  (change: () => Promise<unknown>, onSuccess?: () => void, refresh?: boolean) => Promise<boolean>;

export function TripDetails({ tripId }: { tripId: string }) {
  const [view, setView] = useState<TripView>();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [error, setError] = useState<TripProblem>();
  const [loadError, setLoadError] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  const [pending, setPending] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const running = useRef(false);

  useEffect(() => {
    let active = true;
    travelApi.read(tripId).then((snapshot) => {
      if (active) setView(snapshot);
    }).catch((failure: unknown) => {
      if (active && !redirectOnExpiredSession(failure)) {
        if (failure instanceof AccountRequestError && failure.code === "TRIP_NOT_FOUND") setUnavailable(true);
        else setLoadError(travelError(failure, "Не удалось загрузить поездку"));
      }
    });
    return () => { active = false; };
  }, [tripId]);

  function presentFailure(failure: unknown, fallback: string, saved?: boolean) {
    if (redirectOnExpiredSession(failure)) return;
    if (failure instanceof AccountRequestError && failure.code === "TRIP_NOT_FOUND") {
      setUnavailable(true);
      return;
    }
    const code = failure instanceof AccountRequestError ? failure.code : undefined;
    setError({
      message: saved === undefined ? travelError(failure, fallback) : fallback,
      fields: saved === undefined ? travelFieldErrors(failure) : {},
      retryRead: saved !== undefined || code === "STALE_VERSION",
      saved,
    });
  }

  async function readLatest(saved: boolean) {
    try {
      setView(await travelApi.read(tripId));
      setError(undefined);
    } catch (failure) {
      presentFailure(failure, saved
        ? "Изменения сохранены. Не удалось обновить поездку."
        : "Не удалось обновить поездку. Попробуйте ещё раз", saved);
    }
  }

  async function refreshView() {
    if (running.current) return;
    running.current = true;
    setPending(true);
    try {
      await readLatest(error?.saved ?? false);
    } finally {
      running.current = false;
      setPending(false);
    }
  }

  async function act(change: () => Promise<unknown>, onSuccess?: () => void, refresh = true) {
    if (running.current || error?.retryRead) return false;
    running.current = true;
    setPending(true);
    setError(undefined);
    try {
      try {
        await change();
      } catch (failure) {
        presentFailure(failure, "Не удалось сохранить изменения. Попробуйте ещё раз");
        return false;
      }
      onSuccess?.();
      if (refresh) await readLatest(true);
      return true;
    } finally {
      running.current = false;
      setPending(false);
    }
  }

  function selectTab(next: Tab) {
    if (next !== tab && !error?.retryRead) setError(undefined);
    setTab(next);
    history.replaceState(null, "", "?tab=" + next);
  }

  if (unavailable || loadError) return <section className="trip-section">
    <h1>{unavailable ? "Поездка недоступна" : "Не удалось загрузить поездку"}</h1>
    {!unavailable && <button type="button" onClick={() => location.reload()}>Повторить</button>}
    <a href="/trips">Мои поездки</a>
  </section>;
  if (!view) return <p role="status">Загружаем поездку…</p>;

  const { trip, access } = view;
  const fields = error?.fields ?? {};
  const blocked = pending || Boolean(error?.retryRead);
  const visibleFieldError = tabFields[tab].some((field) => fields[field]);
  return <>
    <a href="/trips">Мои поездки</a>
    <header className="trip-banner">
      <div>
        <h1>{trip.city.name}</h1>
        <p>{dateLabel(trip.startDate)} — {dateLabel(trip.endDate)}</p>
      </div>
      {access.role === "creator" && <button type="button" className="account-secondary" disabled={blocked}
        onClick={() => setDeleteOpen(true)}>Удалить поездку</button>}
    </header>
    <nav className="trip-tabs" role="tablist" aria-label="Разделы поездки">
      {tabIds.map((id) => <button key={id} type="button" id={"tab-" + id} role="tab" aria-selected={tab === id}
        aria-controls={"panel-" + id} onClick={() => selectTab(id)}>{tabs[id]}</button>)}
    </nav>
    {error && !visibleFieldError && <div className="account-alert" role="alert">
      {error.message} {error.retryRead && <button type="button" className="account-secondary" disabled={pending}
        onClick={() => { void refreshView(); }}>Обновить</button>}
    </div>}
    <div role="tabpanel" id={"panel-" + tab} aria-labelledby={"tab-" + tab}>
      {tab === "plan" && <PlanPanel view={view} pending={blocked} act={act} fields={fields} />}
      {tab === "roster" && <RosterPanel view={view} pending={blocked} act={act} fields={fields} />}
      {tab === "expenses" && <ExpensesPanel view={view} pending={blocked} act={act} fields={fields}
        openRoster={() => selectTab("roster")} />}
    </div>
    {deleteOpen && <ConfirmDialog title="Удалить поездку?" text="План поездки будет удалён" action="Удалить поездку"
      pending={pending} cancel={() => setDeleteOpen(false)} confirm={() => {
        void act(() => travelApi.removeTrip(trip.id, trip.version), () => location.assign("/trips"), false)
          .then(() => setDeleteOpen(false));
      }} />}
  </>;
}
