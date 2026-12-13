import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

const password = "A synthetic password 42";
const widths = [320, 375, 768, 1024, 1440, 1920];

async function checkWidths(page: Page) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    const scrolledWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(scrolledWidth).toBeLessThanOrEqual(width);
  }
}

async function fillRegistration(page: Page, email: string) {
  await page.getByLabel("Имя", { exact: true }).fill("Анна");
  await page.getByLabel("Электронная почта").fill(email);
  await page.getByLabel("Пароль").fill(password);
}

async function fillLogin(page: Page, email: string, value = password) {
  await page.getByLabel("Электронная почта").fill(email);
  await page.getByLabel("Пароль").fill(value);
}

test("A-09: регистрация, ссылка из письма, вход, обновление и выход", async ({ page, request }) => {
  const email = "anna@example.test";
  const minimumPassword = "test-123";
  await page.goto("/register");
  await expect(page.getByRole("heading", { name: "Регистрация" })).toBeVisible();
  await fillRegistration(page, email);
  const passwordField = page.getByLabel("Пароль");
  await passwordField.fill(minimumPassword.slice(0, -1));
  await page.getByRole("button", { name: "Создать аккаунт" }).click();
  await expect(page.getByText("Введите пароль длиной от 8 символов")).toBeVisible();
  await passwordField.fill(minimumPassword);
  await page.getByRole("button", { name: "Создать аккаунт" }).click();
  await expect(page.getByRole("heading", { name: "Подтвердите электронную почту" })).toBeVisible();
  await checkWidths(page);

  let link: string | undefined;
  await expect.poll(async () => {
    const mailbox = await request.get("/__test/mail");
    expect(mailbox.ok()).toBe(true);
    const messages = await mailbox.json() as { to: string; url: string }[];
    link = messages.find((mail) => mail.to === email)?.url;
    return link;
  }).toBeTruthy();

  const opened = await page.goto(link!);
  expect(opened?.headers()["referrer-policy"]).toBe("no-referrer");
  await expect(page.getByRole("heading", { name: "Электронная почта подтверждена" })).toBeVisible();
  await checkWidths(page);
  await expect(page).toHaveURL(/\/confirm-email$/);
  const seen = await (await request.get("/__test/request-paths")).json() as string[];
  const token = new URLSearchParams(new URL(link!).hash.slice(1)).get("token")!;
  expect(seen).toContain("/confirm-email");
  expect(seen.every((path) => !path.includes(token) && !path.includes(minimumPassword))).toBe(true);

  await page.getByRole("link", { name: "Войти", exact: true }).click();
  await fillLogin(page, email, minimumPassword);
  await page.getByRole("button", { name: "Войти" }).click();
  await expect(page.getByRole("heading", { name: "Мои поездки" })).toBeVisible();
  await expect(page.getByText("Анна", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Мои поездки" })).toBeVisible();
  await checkWidths(page);
  await page.getByRole("button", { name: "Выйти" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/trips");
  await expect(page).toHaveURL(/\/login$/);
});

test("A-10: приватный экран и ошибки опубликованы на русском", async ({ page }) => {
  const email = "irina@example.test";
  await page.goto("/trips");
  await expect(page).toHaveURL(/\/login$/);
  await fillLogin(page, email, "Incorrect password");
  await page.getByRole("button", { name: "Войти" }).click();
  await expect(page.getByRole("alert")).toHaveText("Проверьте почту и пароль");

  await page.goto("/register");
  await fillRegistration(page, email);
  await page.getByRole("button", { name: "Создать аккаунт" }).click();
  await expect(page.getByRole("heading", { name: "Подтвердите электронную почту" })).toBeVisible();
  await page.goto("/login");
  await fillLogin(page, email);
  await page.getByRole("button", { name: "Войти" }).click();
  await expect(page.getByRole("alert")).toHaveText("Подтвердите почту, чтобы открыть поездки");

  await page.goto("/register");
  await fillRegistration(page, email);
  await page.getByRole("button", { name: "Создать аккаунт" }).click();
  await expect(page.getByRole("alert")).toHaveText("Эта почта уже используется");
  await page.goto("/confirm-email#token=" + "x".repeat(43));
  await expect(page.getByRole("alert")).toHaveText("Ссылка подтверждения недействительна");
});

test("A-10: шесть ширин, порядок фокуса и защита от повторной отправки", async ({ page }) => {
  await page.goto("/register");
  await expect(page.getByRole("heading", { name: "Регистрация" })).toBeVisible();
  for (const [path, title] of [["/register", "Регистрация"], ["/login", "Вход"]]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await checkWidths(page);
  }

  await page.goto("/register");
  const name = page.getByLabel("Имя", { exact: true });
  const email = page.getByLabel("Электронная почта");
  const secret = page.getByLabel("Пароль");
  const submit = page.getByRole("button", { name: "Создать аккаунт" });
  for (const control of [name, email, secret, submit]) {
    await page.keyboard.press("Tab");
    await expect(control).toBeFocused();
    await expect(control).toHaveCSS("outline-style", "solid");
  }
  await fillRegistration(page, "retry@example.test");
  let calls = 0;
  let release!: () => void;
  const delayed = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/v1/auth/register", async (route) => {
    calls += 1;
    await delayed;
    await route.fulfill({ status: 503, json: { error: { code: "SERVICE_UNAVAILABLE" } } });
  });
  try {
    await secret.press("Enter");
    const pending = page.getByRole("button", { name: "Подождите…" });
    await expect(pending).toBeDisabled();
    await pending.evaluate((element) => (element as HTMLButtonElement).click());
    await expect.poll(() => calls).toBe(1);
  } finally {
    release();
  }
  await expect(page.getByRole("alert")).toHaveText("Не удалось отправить форму. Попробуйте ещё раз");
  await expect(email).toHaveValue("retry@example.test");
});
