import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { City } from "../../../../../packages/contracts/travel.ts";
import { redirectOnExpiredSession, travelApi, travelError, travelFieldErrors } from "../../shared/travel-api.ts";
import { useAttemptKey } from "./helpers.ts";
import { FieldMessage, fieldAria } from "./field-message.tsx";

export function NewTrip() {
  const [cities, setCities] = useState<City[]>();
  const [loadError, setLoadError] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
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
    setError("");
    setFields({});
    if (input.endDate < input.startDate) {
      setFields({ endDate: "Окончание поездки должно быть не раньше начала" });
      return;
    }
    setPending(true);
    sending.current = true;
    try {
      const { trip } = await travelApi.create(input, keys.forPayload(input));
      window.location.assign("/trips/" + trip.id);
    } catch (failure) {
      if (!redirectOnExpiredSession(failure)) {
        const messages = travelFieldErrors(failure);
        setFields(messages);
        if (!messages.cityId && !messages.startDate && !messages.endDate) {
          setError(travelError(failure, "Не удалось создать поездку. Попробуйте ещё раз"));
        }
      }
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
      <div>
        <label>Город<select name="city" required defaultValue="" {...fieldAria("new-city-error", fields.cityId)}>
          <option value="" disabled>Выберите город</option>
          {cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}
        </select></label>
        <FieldMessage id="new-city-error" message={fields.cityId} />
      </div>
      <div className="trip-fields">
        <div>
          <label>Начало поездки<input name="start" type="date" required {...fieldAria("new-start-error", fields.startDate)} /></label>
          <FieldMessage id="new-start-error" message={fields.startDate} />
        </div>
        <div>
          <label>Окончание поездки<input name="end" type="date" required {...fieldAria("new-end-error", fields.endDate)} /></label>
          <FieldMessage id="new-end-error" message={fields.endDate} />
        </div>
      </div>
      {error && <p role="alert" className="account-alert">{error}</p>}
      <button type="submit" disabled={pending}>{pending ? "Сохраняем…" : "Создать поездку"}</button>
    </form>}
  </>;
}
