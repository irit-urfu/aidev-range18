import { useState } from "react";
import type { FormEvent } from "react";
import type { MemberInput, TripView } from "../../../../../packages/contracts/travel.ts";
import { travelApi } from "../../shared/travel-api.ts";
import { FieldMessage, fieldAria } from "./field-message.tsx";
import type { TripAction } from "./trip-details.tsx";

export function RosterPanel({ view, pending, act, fields }: {
  view: TripView; pending: boolean; act: TripAction; fields: Record<string, string>;
}) {
  const { trip, roster, access, expenses } = view;
  const creator = access.role === "creator";
  const [kind, setKind] = useState<MemberInput["kind"]>("account");
  const memberError = kind === "account" ? fields.email : fields.name;

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const value = String(new FormData(form).get("member") ?? "");
    const input: MemberInput = kind === "account" ? { kind, email: value } : { kind, name: value };
    void act(() => travelApi.addMember(trip.id, trip.version, input), () => form.reset());
  }

  return <section className="trip-section">
    <p className="trip-status">{roster.locked ? "Состав подтверждён" : "Состав открыт"}</p>
    <ol className="trip-list">
      {roster.members.map((member) => <li key={member.id} className="trip-item">
        <strong>{member.name}</strong>
        <small>{member.isCreator ? "Создатель" : member.kind === "account" ? "Участник с аккаунтом" : "Участник по имени"}</small>
        {creator && !roster.locked && !member.isCreator && (
          <button type="button" className="account-secondary" disabled={pending} onClick={() => {
            void act(() => travelApi.dropMember(trip.id, trip.version, member.id));
          }}>Исключить участника</button>
        )}
      </li>)}
    </ol>
    {creator && !roster.locked && <>
      <form className="trip-form trip-surface" onSubmit={add}>
        <label>Как добавить<select value={kind} onChange={(event) => setKind(event.target.value === "account" ? "account" : "named")}>
          <option value="account">По электронной почте</option>
          <option value="named">По имени</option>
        </select></label>
        {kind === "account"
          ? <label key="account">Электронная почта<input type="email" name="member" required
            {...fieldAria("roster-member-error", memberError)} /></label>
          : <label key="named">Имя участника<input name="member" required
            {...fieldAria("roster-member-error", memberError)} /></label>}
        <FieldMessage id="roster-member-error" message={memberError} />
        <button type="submit" disabled={pending}>Добавить участника</button>
      </form>
      <button type="button" disabled={pending} onClick={() => {
        void act(() => travelApi.lock(trip.id, trip.version, true));
      }}>Подтвердить состав</button>
    </>}
    {creator && roster.locked && expenses.expenses.length === 0 && (
      <button type="button" className="account-secondary" disabled={pending} onClick={() => {
        void act(() => travelApi.lock(trip.id, trip.version, false));
      }}>Снять подтверждение</button>
    )}
    {creator && roster.locked && expenses.expenses.length > 0 && <p>Состав изменится после удаления всех расходов</p>}
    {!creator && !roster.locked && <button type="button" className="account-secondary" disabled={pending} onClick={() => {
      void act(() => travelApi.leave(trip.id, trip.version), () => window.location.assign("/trips"), false);
    }}>Покинуть поездку</button>}
  </section>;
}
