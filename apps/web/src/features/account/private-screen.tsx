import { useEffect, useState } from "react";
import { accountApi, AccountRequestError } from "../../shared/account-api.ts";
import { TripListScreen } from "../trips/trip-list.tsx";

export function PrivateScreen() {
  const [name, setName] = useState<string>();
  const [readError, setReadError] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    let active = true;
    accountApi.session().then((account) => {
      if (active) {
        setName(account.name);
      }
    }).catch((failure: unknown) => {
      if (!active) {
        return;
      }
      if (failure instanceof AccountRequestError && failure.code === "SESSION_REQUIRED") {
        window.location.replace("/login");
      } else {
        setReadError(true);
      }
    });
    return () => { active = false; };
  }, []);

  async function logout() {
    setLeaving(true);
    setLogoutError(false);
    try {
      await accountApi.logout();
      window.location.replace("/login");
    } catch {
      setLogoutError(true);
      setLeaving(false);
    }
  }

  if (readError) {
    return (
      <>
        <h1>Доступ к аккаунту</h1>
        <p className="account-alert" role="alert">Не удалось проверить сессию</p>
        <button type="button" onClick={() => window.location.reload()}>Повторить</button>
      </>
    );
  }
  if (name === undefined) {
    return <p role="status">Подождите…</p>;
  }
  return (
    <>
      <h1>Мои поездки</h1>
      <p className="account-user">{name}</p>
      <TripListScreen />
      {logoutError && <p className="account-alert" role="alert">Не удалось выйти. Попробуйте ещё раз</p>}
      <button className="account-secondary" type="button" disabled={leaving} onClick={() => { void logout(); }}>
        {leaving ? "Подождите…" : "Выйти"}
      </button>
    </>
  );
}
