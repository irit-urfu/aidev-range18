import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { minimumPasswordLength } from "../../../../../packages/contracts/account.ts";
import { accountApi, AccountRequestError } from "../../shared/account-api.ts";

const retryMessage = "Не удалось отправить форму. Попробуйте ещё раз";
const messages: Record<string, string> = {
  EMAIL_TAKEN: "Эта почта уже используется",
  INVALID_CREDENTIALS: "Проверьте почту и пароль",
  EMAIL_UNVERIFIED: "Подтвердите почту, чтобы открыть поездки",
  LOGIN_RATE_LIMITED: "Слишком много попыток. Попробуйте через несколько минут",
};

const fieldMessages: Record<string, string> = {
  INVALID_NAME: "Введите имя длиной от 1 до 80 символов",
  INVALID_EMAIL: "Введите корректный адрес электронной почты",
  INVALID_PASSWORD: `Введите пароль длиной от ${minimumPasswordLength} символов`,
};

export function AccountForm({ mode }: { mode: "register" | "login" }) {
  const registration = mode === "register";
  const submitting = useRef(false);
  const [pending, setPending] = useState(false);
  const [registered, setRegistered] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) {
      return;
    }

    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "");
    const password = String(data.get("password") ?? "");
    const name = String(data.get("name") ?? "");
    submitting.current = true;
    setPending(true);
    setError("");
    setFieldErrors({});

    try {
      if (registration) {
        await accountApi.register({ name, email, password });
        setRegistered(true);
      } else {
        await accountApi.login(email, password);
        window.location.assign("/trips");
      }
    } catch (failure) {
      if (!(failure instanceof AccountRequestError)) {
        setError(retryMessage);
      } else if (failure.code === "VALIDATION_FAILED") {
        setFieldErrors(failure.fields);
        setError(registration ? "Проверьте поля формы" : messages.INVALID_CREDENTIALS);
      } else {
        setError(messages[failure.code] ?? retryMessage);
      }
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  if (registered) {
    return (
      <>
        <h1>Подтвердите электронную почту</h1>
        <p>Мы отправили письмо. Откройте ссылку из письма, чтобы войти в поездки.</p>
        <a className="account-link" href="/login">Войти</a>
      </>
    );
  }

  return (
    <>
      <h1>{registration ? "Регистрация" : "Вход"}</h1>
      <form className="account-form" onSubmit={(event) => { void submit(event); }} noValidate aria-busy={pending}>
        {registration && (
          <AccountField name="name" label="Имя" type="text" autoComplete="name" error={fieldErrors.name} />
        )}
        <AccountField name="email" label="Электронная почта" type="email" autoComplete="email" error={fieldErrors.email} />
        <AccountField name="password" label="Пароль" type="password"
          autoComplete={registration ? "new-password" : "current-password"} error={fieldErrors.password} />
        {error && <p className="account-alert" role="alert">{error}</p>}
        <button type="submit" disabled={pending}>
          {pending ? "Подождите…" : registration ? "Создать аккаунт" : "Войти"}
        </button>
      </form>
      <a className="account-link" href={registration ? "/login" : "/register"}>
        {registration ? "Уже есть аккаунт? Войти" : "Создать аккаунт"}
      </a>
    </>
  );
}

function AccountField({ name, label, type, autoComplete, error }: {
  name: string;
  label: string;
  type: string;
  autoComplete: string;
  error?: string;
}) {
  return (
    <div className="account-field">
      <label htmlFor={name}>{label}</label>
      <input id={name} name={name} type={type} autoComplete={autoComplete} required
        aria-invalid={Boolean(error)} aria-describedby={error ? name + "-error" : undefined} />
      {error && <small id={name + "-error"}>{fieldMessages[error]}</small>}
    </div>
  );
}
