import { useEffect, useState } from "react";
import type { TripList } from "../../../../../packages/contracts/travel.ts";
import { redirectOnExpiredSession, travelApi } from "../../shared/travel-api.ts";
import { dateLabel } from "./helpers.ts";

export function TripListScreen() {
  const [list, setList] = useState<TripList["trips"]>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    travelApi.list().then(({ trips }) => {
      if (active) setList(trips);
    }).catch((failure: unknown) => {
      if (active && !redirectOnExpiredSession(failure)) setError(true);
    });
    return () => { active = false; };
  }, [attempt]);

  return (
    <section className="trip-section">
      <a className="trip-action" href="/trips/new">Новая поездка</a>
      {error && <>
        <p role="alert" className="account-alert">Не удалось загрузить поездки</p>
        <button type="button" onClick={() => { setError(false); setAttempt(attempt + 1); }}>Повторить</button>
      </>}
      {!list && !error && <p role="status">Загружаем поездки…</p>}
      {list?.length === 0 && <p>Пока нет поездок</p>}
      {list && list.length > 0 && <ul className="trip-list">
        {list.map(({ trip, role }) => (
          <li key={trip.id} className="trip-item">
            <a href={"/trips/" + trip.id}><strong>{trip.city.name}</strong></a>
            <span>{dateLabel(trip.startDate)} — {dateLabel(trip.endDate)}</span>
            <small>{role === "creator" ? "Создатель" : "Участник"}</small>
          </li>
        ))}
      </ul>}
    </section>
  );
}
