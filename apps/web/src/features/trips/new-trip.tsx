import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { City } from "../../../../../packages/contracts/travel.ts";
import { redirectOnExpiredSession, travelApi, travelError } from "../../shared/travel-api.ts";
import { useAttemptKey } from "./helpers.ts";

export function NewTrip() {
  const [cities, setCities] = useState<City[]>();
  const [loadError, setLoadError] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const sending = useRef(false);
  const keys = useAttemptKey();

  useEffect(() => {
    let active = true;
    travelApi.cities().then((result) => {
      if (active) setCities(result.cities);
    }).catch((failure: unknown) => {
      if (active && !redirectOnExpiredSession(failure)) setLoadError(true);
    });
    return () => { active = false; };
  }, []);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const data = new FormData(event.currentTarget);
    const input = {
      cityId: String(data.get("city") ?? ""), startDate: String(data.get("start") ?? ""), endDate: String(data.get("end") ?? ""),
    };
    if (input.endDate < input.startDate) {
      setError("Окончание поездки должно быть не раньше начала");
      return;
    }
    setError("");
    setPending(true);
    sending.current = true;
    try {
      const { trip } = await travelApi.create(input, keys.forPayload(input));
      window.location.assign("/trips/" + trip.id);
    } catch (failure) {
      if (!redirectOnExpiredSession(failure)) setError(travelError(failure, "Не удалось создать поездку. Попробуйте ещё раз"));
      setPending(false);
      sending.current = false;
    }
  }

  return <>
    <a href="/trips">Мои поездки</a>
    <h1>Новая поездка</h1>
    {loadError && <>
      <p className="account-alert" role="alert">Не удалось загрузить города</p>
      <button type="button" onClick={() => window.location.reload()}>Повторить</button>
    </>}
    {!cities && !loadError && <p role="status">Загружаем города…</p>}
    {cities?.length === 0 && <p>Нет доступных городов</p>}
    {cities && cities.length > 0 && <form className="trip-form" onSubmit={(event) => { void create(event); }}>
      <label>Город<select name="city" required defaultValue="">
        <option value="" disabled>Выберите город</option>
        {cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}
      </select></label>
      <div className="trip-fields">
        <label>Начало поездки<input name="start" type="date" required /></label>
        <label>Окончание поездки<input name="end" type="date" required /></label>
      </div>
      {error && <p role="alert" className="account-alert">{error}</p>}
      <button type="submit" disabled={pending}>{pending ? "Сохраняем…" : "Создать поездку"}</button>
    </form>}
  </>;
}
