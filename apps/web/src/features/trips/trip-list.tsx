import { useEffect, useRef, useState } from "react";
import type { TripList } from "../../../../../packages/contracts/travel.ts";
import { redirectOnExpiredSession, travelApi } from "../../shared/travel-api.ts";
import { dateLabel } from "./helpers.ts";

export function TripListScreen() {
  const [list, setList] = useState<TripList["trips"]>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [searchText, setSearchText] = useState("");
  const searchField = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    travelApi.list().then(({ trips }) => {
      if (active) setList(trips);
    }).catch((failure: unknown) => {
      if (active && !redirectOnExpiredSession(failure)) setError(true);
    });
    return () => { active = false; };
  }, [attempt]);

  const cityQuery = searchText.trim().toLocaleLowerCase("ru");
  const visibleTrips = cityQuery
    ? list?.filter(({ trip }) => trip.city.name.toLocaleLowerCase("ru").includes(cityQuery))
    : list;

  return (
    <section className="trip-section">
      <a className="trip-action" href="/trips/new">Новая поездка</a>
      {error && <>
        <p role="alert" className="account-alert">Не удалось загрузить поездки</p>
        <button type="button" onClick={() => { setError(false); setAttempt(attempt + 1); }}>Повторить</button>
      </>}
      {!list && !error && <p role="status">Загружаем поездки…</p>}
      {list?.length === 0 && <p>Пока нет поездок</p>}
      {list && list.length > 0 && <>
        <div className="trip-search" role="search" aria-label="Поиск поездок">
          <div className="account-field">
            <label htmlFor="trip-city-search">Город поездки</label>
            <input id="trip-city-search" ref={searchField} value={searchText}
              onChange={(event) => setSearchText(event.target.value)} />
          </div>
          {searchText && <button className="account-secondary" type="button" onClick={() => {
            setSearchText("");
            searchField.current?.focus();
          }}>Очистить поиск</button>}
        </div>
        {visibleTrips?.length === 0 && <p role="status">По вашему запросу ничего не найдено</p>}
        {visibleTrips && visibleTrips.length > 0 && <ul className="trip-list">
          {visibleTrips.map(({ trip, role }) => (
            <li key={trip.id} className="trip-item">
              <a href={"/trips/" + trip.id}><strong>{trip.city.name}</strong></a>
              <span>{dateLabel(trip.startDate)} — {dateLabel(trip.endDate)}</span>
              <small>{role === "creator" ? "Создатель" : "Участник"}</small>
            </li>
          ))}
        </ul>}
      </>}
    </section>
  );
}
