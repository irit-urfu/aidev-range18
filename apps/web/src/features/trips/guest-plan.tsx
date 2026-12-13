import { useEffect, useState } from "react";
import type { GuestPlan as GuestPlanView } from "../../../../../packages/contracts/travel.ts";
import { travelApi, travelError } from "../../shared/travel-api.ts";
import { dateLabel, dayLabel } from "./helpers.ts";

export function GuestPlan({ token }: { token: string }) {
  const [plan, setPlan] = useState<GuestPlanView>();
  const [date, setDate] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    travelApi.shared(token).then((result) => {
      if (active) {
        setPlan(result);
        setDate(result.days[0]?.date ?? "");
      }
    }).catch((failure: unknown) => {
      if (active) setError(travelError(failure, "Не удалось загрузить план"));
    });
    return () => { active = false; };
  }, [token]);
  if (error) return <section className="trip-section">
    <h1>План поездки</h1>
    <p role="alert" className="account-alert">{error}</p>
    <button type="button" onClick={() => location.reload()}>Повторить</button>
  </section>;
  if (!plan) return <p role="status">Загружаем план…</p>;
  const selected = plan.days.find((day) => day.date === date);
  return <>
    <header className="trip-banner">
      <div>
        <h1>{plan.cityName}</h1>
        <p>{dateLabel(plan.startDate)} — {dateLabel(plan.endDate)}</p>
      </div>
    </header>
    <label className="trip-select">День<select value={date} onChange={(event) => setDate(event.target.value)}>
      {plan.days.map((day) => <option key={day.date} value={day.date}>{dayLabel(day.date)}</option>)}
    </select></label>
    {selected?.places.length ? <ol className="trip-list">
      {selected.places.map((place, index) => <li className="trip-item" key={index}>{place.name}</li>)}
    </ol> : <p>На этот день пока ничего не запланировано</p>}
  </>;
}
