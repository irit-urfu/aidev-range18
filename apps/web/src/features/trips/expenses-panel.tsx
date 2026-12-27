import { useState } from "react";
import type { FormEvent } from "react";
import type { Expense, TripView } from "../../../../../packages/contracts/travel.ts";
import { travelApi } from "../../shared/travel-api.ts";
import { amountInput, money, parseAmount, useAttemptKey } from "./helpers.ts";
import { ConfirmDialog } from "./confirm-dialog.tsx";
import { FieldMessage, fieldAria } from "./field-message.tsx";
import type { TripAction } from "./trip-details.tsx";

type ExpenseForm = { editing?: Expense };

export function ExpensesPanel({ view, pending, act, fields, openRoster }: {
  view: TripView; pending: boolean; act: TripAction; fields: Record<string, string>; openRoster: () => void;
}) {
  const { trip, roster, expenses, access } = view;
  const [form, setForm] = useState<ExpenseForm>();
  const [deleting, setDeleting] = useState<Expense>();
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});
  const keys = useAttemptKey();
  const members = new Map(roster.members.map(({ id, name }) => [id, name]));
  const messages = { ...fields, ...localErrors };

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const title = String(data.get("title") ?? "").trim();
    const amountKop = parseAmount(String(data.get("amount") ?? ""));
    const memberIds = data.getAll("members").map(String);
    const invalid: Record<string, string> = {};
    if (!title) invalid.title = "Введите название расхода";
    if (!amountKop) invalid.amountKop = "Введите положительную сумму с точностью до копейки";
    if (!memberIds.length) invalid.memberIds = "Выберите участников разделения";
    setLocalErrors(invalid);
    if (!title || !amountKop || !memberIds.length) {
      return;
    }
    const input = { title, amountKop, memberIds };
    const editing = form?.editing;
    void act(
      () => editing
        ? travelApi.editExpense(trip.id, trip.version, editing.id, input)
        : travelApi.addExpense(trip.id, trip.version, input, keys.forPayload(input)),
      () => { keys.clear(); setForm(undefined); },
    );
  }

  function openForm(editing?: Expense) {
    setLocalErrors({});
    keys.clear();
    setForm({ editing });
  }

  return <section className="trip-section">
    <p className="trip-total"><strong>Всего расходов</strong> {money(expenses.totalKop)}</p>
    {!roster.locked && <>
      <p>Для добавления расхода нужен подтверждённый состав.</p>
      <button type="button" className="account-secondary" onClick={openRoster}>Открыть участников</button>
    </>}
    {roster.locked && !form && <button type="button" disabled={pending} onClick={() => openForm()}>Добавить расход</button>}
    {form && <form className="trip-form trip-surface" key={form.editing?.id ?? "new"} onSubmit={save} noValidate>
      <div>
        <label>Название расхода<input name="title" defaultValue={form.editing?.title}
          {...fieldAria("expense-title-error", messages.title)} /></label>
        <FieldMessage id="expense-title-error" message={messages.title} />
      </div>
      <div>
        <label>Сумма, ₽<input name="amount" inputMode="decimal" defaultValue={form.editing ? amountInput(form.editing.amountKop) : ""}
          {...fieldAria("expense-amount-error", messages.amountKop)} /></label>
        <FieldMessage id="expense-amount-error" message={messages.amountKop} />
      </div>
      <p>Плательщик: {members.get(form.editing?.payerId ?? access.memberId)}</p>
      <fieldset className="trip-checks" {...fieldAria("expense-members-error", messages.memberIds)}>
        <legend>Участники разделения</legend>
        {roster.members.map(({ id, name }) => <label key={id}>
          <input type="checkbox" name="members" value={id}
            defaultChecked={form.editing ? form.editing.shares.some((share) => share.memberId === id) : true} />
          {name}
        </label>)}
      </fieldset>
      <FieldMessage id="expense-members-error" message={messages.memberIds} />
      <div className="trip-actions">
        <button type="button" className="account-secondary" disabled={pending} onClick={() => setForm(undefined)}>Отмена</button>
        <button type="submit" disabled={pending}>Сохранить расход</button>
      </div>
    </form>}
    {expenses.expenses.length === 0 && <p>Пока нет расходов</p>}
    {expenses.expenses.length > 0 && <ul className="trip-list">
      {expenses.expenses.map((expense) => <li key={expense.id} className="trip-item">
        <strong>{expense.title}</strong>
        <span>{money(expense.amountKop)} · Плательщик: {members.get(expense.payerId)}</span>
        <ul className="trip-shares">
          {expense.shares.map((share) => <li key={share.memberId}>{members.get(share.memberId)} · {money(share.shareKop)}</li>)}
        </ul>
        {expense.payerId === access.memberId && <div className="trip-actions">
          <button type="button" className="account-secondary" disabled={pending} onClick={() => openForm(expense)}>Изменить расход</button>
          <button type="button" className="account-secondary" disabled={pending} onClick={() => setDeleting(expense)}>Удалить расход</button>
        </div>}
      </li>)}
    </ul>}
    <section className="trip-surface trip-section">
      <h2>Балансы</h2>
      <dl className="trip-balances">
        {expenses.balances.map(({ memberId, balanceKop }) => <div key={memberId}>
          <dt>{members.get(memberId)}</dt><dd>{money(balanceKop, true)}</dd>
        </div>)}
      </dl>
      <h2>Рекомендуемые переводы</h2>
      {expenses.transfers.length === 0 ? <p>Переводы не нужны</p> : <ul className="trip-list">
        {expenses.transfers.map((transfer) => <li key={transfer.fromMemberId + transfer.toMemberId}>
          {members.get(transfer.fromMemberId)} → {members.get(transfer.toMemberId)} · {money(transfer.amountKop)}
        </li>)}
      </ul>}
    </section>
    {deleting && <ConfirmDialog title="Удалить расход?" text={deleting.title} action="Удалить расход"
      pending={pending} cancel={() => setDeleting(undefined)} confirm={() => {
        void act(() => travelApi.dropExpense(trip.id, trip.version, deleting.id), () => setForm(undefined))
          .then(() => setDeleting(undefined));
      }} />}
  </section>;
}
