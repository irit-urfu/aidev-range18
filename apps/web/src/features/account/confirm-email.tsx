import { useEffect, useState } from "react";
import { accountApi, AccountRequestError } from "../../shared/account-api.ts";

type ConfirmationState = "pending" | "confirmed" | "invalid" | "retry";

export function ConfirmEmail({ token }: { token: string | null }) {
  const [status, setStatus] = useState<ConfirmationState>(token ? "pending" : "invalid");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!token) {
      return;
    }
    let active = true;
    accountApi.confirm(token).then(() => {
      if (active) {
        setStatus("confirmed");
      }
    }).catch((failure: unknown) => {
      if (active) {
        setStatus(failure instanceof AccountRequestError && failure.code === "INVALID_CONFIRMATION_LINK" ? "invalid" : "retry");
      }
    });
    return () => { active = false; };
  }, [token, attempt]);

  if (status === "confirmed") {
    return (
      <>
        <h1>Электронная почта подтверждена</h1>
        <a className="account-link" href="/login">Войти</a>
      </>
    );
  }

  return (
    <>
      <h1>Подтверждение электронной почты</h1>
      {status === "pending" && <p role="status">Подождите…</p>}
      {status === "invalid" && (
        <>
          <p className="account-alert" role="alert">Ссылка подтверждения недействительна</p>
          <a className="account-link" href="/login">Войти</a>
        </>
      )}
      {status === "retry" && (
        <>
          <p className="account-alert" role="alert">Не удалось подтвердить почту. Попробуйте ещё раз</p>
          <button type="button" onClick={() => { setStatus("pending"); setAttempt(attempt + 1); }}>Повторить</button>
        </>
      )}
    </>
  );
}
