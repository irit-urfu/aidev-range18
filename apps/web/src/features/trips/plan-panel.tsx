import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { Place, TripView } from "../../../../../packages/contracts/travel.ts";
import { travelApi } from "../../shared/travel-api.ts";
import { dayLabel, useAttemptKey } from "./helpers.ts";
import { FieldMessage, fieldAria } from "./field-message.tsx";
import type { TripAction } from "./trip-details.tsx";

export function PlanPanel({ view, pending, act, fields }: {
  view: TripView; pending: boolean; act: TripAction; fields: Record<string, string>;
}) {
  const { trip, plan, access } = view;
  const creator = access.role === "creator";
  const [day, setDay] = useState(plan.days[0]?.date ?? trip.startDate);
  const [places, setPlaces] = useState<Place[]>();
  const [placesError, setPlacesError] = useState(false);
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const keys = useAttemptKey();
  const current = plan.days.find(({ date }) => date === day);

  useEffect(() => {
    if (!creator) return;
    let active = true;
    travelApi.places(trip.id).then((result) => {
      if (active) setPlaces(result.places);
    }).catch(() => {
      if (active) setPlacesError(true);
    });
    return () => { active = false; };
  }, [creator, trip.id, catalogAttempt]);

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const placeId = String(new FormData(form).get("place") ?? "");
    const input = { placeId, date: day };
    void act(() => travelApi.addEntry(trip.id, trip.version, input, keys.forPayload(input)), () => {
      keys.clear();
      form.reset();
    });
  }

  function move(index: number, offset: number) {
    if (!current) return;
    const ids = current.entries.map(({ id }) => id);
    const target = index + offset;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    void act(() => travelApi.reorder(trip.id, trip.version, day, ids));
  }

  return <section className="trip-section">
    <label className="trip-select">День<select value={day} onChange={(event) => setDay(event.target.value)}
      {...fieldAria("plan-day-error", fields.date)}>
      {plan.days.map(({ date }) => <option key={date} value={date}>{dayLabel(date)}</option>)}
    </select></label>
    <FieldMessage id="plan-day-error" message={fields.date} />
    {!current?.entries.length && <p>На этот день пока ничего не запланировано</p>}
    {current && current.entries.length > 0 && <ol className="trip-list">
      {current.entries.map(({ id, place }, index) => <li className="trip-item" key={id}>
        <strong>{place.name}</strong>
        <span>{place.description}</span>
        {creator && <div className="trip-actions">
          <button type="button" className="account-secondary" disabled={pending || index === 0} onClick={() => move(index, -1)}>Выше</button>
          <button type="button" className="account-secondary" disabled={pending || index === current.entries.length - 1} onClick={() => move(index, 1)}>Ниже</button>
          <button type="button" className="account-secondary" disabled={pending} onClick={() => {
            void act(() => travelApi.dropEntry(trip.id, trip.version, id));
          }}>Удалить из плана</button>
        </div>}
      </li>)}
    </ol>}
    {creator && <section className="trip-section trip-surface">
      <h2>Каталог мест</h2>
      {placesError && <>
        <p role="alert" className="account-alert">Не удалось загрузить каталог</p>
        <button type="button" onClick={() => { setPlacesError(false); setCatalogAttempt(catalogAttempt + 1); }}>Повторить</button>
      </>}
      {!places && !placesError && <p role="status">Загружаем каталог…</p>}
      {places?.length === 0 && <p>В каталоге пока нет мест</p>}
      {places && places.length > 0 && <form className="trip-form" onSubmit={add}>
        <label>Место<select name="place" required defaultValue="" {...fieldAria("plan-place-error", fields.placeId)}>
          <option value="" disabled>Выберите место</option>
          {places.map((place) => <option key={place.id} value={place.id}>{place.name}</option>)}
        </select></label>
        <FieldMessage id="plan-place-error" message={fields.placeId} />
        <button type="submit" disabled={pending}>Добавить в план</button>
      </form>}
    </section>}
  </section>;
}
