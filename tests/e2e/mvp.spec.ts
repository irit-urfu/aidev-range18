import { expect, test } from "@playwright/test";
import type { APIRequestContext, Page } from "@playwright/test";

const demoOrigin = "https://127.0.0.1:4177";
const password = "Учебный пароль 42";

async function checkWidths(page: Page) {
  for (const width of [320, 375, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
}

async function prepareAccount(request: APIRequestContext, email: string, name: string) {
  const headers = { origin: demoOrigin };
  const registered = await request.post("/api/v1/auth/register", { headers, data: { name, email, password } });
  expect(registered.status()).toBe(201);
  let token: string | null = null;
  await expect.poll(async () => {
    const response = await request.get("/__test/mail");
    const messages = await response.json() as { to: string; url: string }[];
    const message = messages.find((mail) => mail.to === email);
    token = message ? new URLSearchParams(new URL(message.url).hash.slice(1)).get("token") : null;
    return Boolean(token);
  }).toBe(true);
  const confirmation = await request.post("/api/v1/auth/confirm-email", { headers, data: { token } });
  expect(confirmation.status()).toBe(204);
}

test("С-1, С-4, С-5: поездка, план, состав, расчёты и удаление", async ({ page, request }) => {
  const ownerEmail = "mvp-owner@example.test";
  const memberEmail = "mvp-member@example.test";
  await prepareAccount(request, ownerEmail, "Анна");
  await prepareAccount(request, memberEmail, "Михаил");
  await page.goto("/login");
  await page.getByLabel("Электронная почта").fill(ownerEmail);
  await page.getByLabel("Пароль").fill(password);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Мои поездки" })).toBeVisible();
  const createTrip = page.getByRole("link", { name: "Новая поездка" });
  await expect(createTrip).toBeVisible();
  await checkWidths(page);
  await createTrip.click();
  await expect(page.getByRole("heading", { name: "Новая поездка" })).toBeVisible();
  await checkWidths(page);
  await page.getByLabel("Город").selectOption({ label: "Казань" });
  await page.getByLabel("Начало поездки").fill("2027-06-12");
  await page.getByLabel("Окончание поездки").fill("2027-06-14");
  await page.getByRole("button", { name: "Создать поездку" }).click();
  await expect(page.getByRole("heading", { name: "Казань", exact: true })).toBeVisible();

  const plan = page.getByRole("tabpanel", { name: "План" });
  await plan.getByLabel("День").selectOption("2027-06-12");
  await plan.getByLabel("Место").selectOption({ label: "Казанский кремль" });
  await plan.getByRole("button", { name: "Добавить в план" }).click();
  await expect(plan.getByRole("listitem").filter({ hasText: "Казанский кремль" })).toBeVisible();
  await checkWidths(page);

  await page.getByRole("tab", { name: "Участники" }).click();
  const roster = page.getByRole("tabpanel", { name: "Участники" });
  await roster.getByLabel("Как добавить").selectOption("account");
  await roster.getByLabel("Электронная почта").fill("unknown-mvp@example.test");
  await roster.getByRole("button", { name: "Добавить участника" }).click();
  await expect(page.getByRole("alert")).toContainText("Подтверждённый аккаунт с этой почтой не найден");
  await expect(roster.getByLabel("Электронная почта")).toHaveValue("unknown-mvp@example.test");
  await roster.getByLabel("Электронная почта").fill(memberEmail);
  await roster.getByRole("button", { name: "Добавить участника" }).click();
  await expect(roster.getByRole("listitem").filter({ hasText: "Михаил" })).toBeVisible();
  await roster.getByLabel("Как добавить").selectOption("named");
  await roster.getByLabel("Имя участника").fill("Лена");
  await roster.getByRole("button", { name: "Добавить участника" }).click();
  await expect(roster.getByRole("listitem").filter({ hasText: "Лена" })).toBeVisible();
  await roster.getByRole("button", { name: "Подтвердить состав" }).click();
  await expect(roster.getByText("Состав подтверждён", { exact: true })).toBeVisible();

  await page.getByRole("tab", { name: "Расходы" }).click();
  const expenses = page.getByRole("tabpanel", { name: "Расходы" });
  await expenses.getByRole("button", { name: "Добавить расход" }).click();
  await expenses.getByLabel("Название расхода").fill("Обед");
  await expenses.getByLabel("Сумма, ₽").fill("4800,00");
  for (const name of ["Анна", "Михаил", "Лена"]) {
    await expenses.getByRole("checkbox", { name, exact: true }).check();
  }
  await expenses.getByRole("button", { name: "Сохранить расход" }).click();
  await expect(expenses.getByText("Обед", { exact: true })).toBeVisible();
  await expect(expenses.getByRole("heading", { name: "Рекомендуемые переводы" })).toBeVisible();
  await expect(expenses.getByText(/4\s800,00\s₽/).first()).toBeVisible();
  await expect(expenses.getByText(/3\s200,00\s₽/).first()).toBeVisible();
  await checkWidths(page);

  await page.reload();
  await page.getByRole("tab", { name: "Расходы" }).click();
  await expect(expenses.getByText("Обед", { exact: true })).toBeVisible();
  await expenses.getByRole("button", { name: "Изменить расход" }).click();
  await expenses.getByLabel("Сумма, ₽").fill("3000");
  await expenses.getByRole("button", { name: "Сохранить расход" }).click();
  await expect(expenses.getByText(/3\s000,00\s₽/).first()).toBeVisible();
  await expenses.getByRole("button", { name: "Удалить расход" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Удалить расход" }).click();
  await expect(expenses.getByText("Обед", { exact: true })).toHaveCount(0);
  await page.getByRole("tab", { name: "Участники" }).click();
  await expect(roster.getByRole("button", { name: "Подтвердить состав" })).toBeVisible();

  await checkWidths(page);
  await page.getByRole("button", { name: "Удалить поездку" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Отмена" }).click();
  await expect(page.getByRole("heading", { name: "Казань", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Удалить поездку" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Удалить поездку" }).click();
  await expect(page.getByRole("heading", { name: "Мои поездки" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Казань/ })).toHaveCount(0);
});

test("С-3: подготовленная ссылка открывает только план в браузере гостя", async ({ page }) => {
  const opened = await page.goto("/shared/lab10-kazan-public-plan");
  expect(opened?.headers()["referrer-policy"]).toBe("no-referrer");
  await expect(page.getByRole("heading", { name: "Казань", exact: true })).toBeVisible();
  await expect(page.getByText("Казанский кремль", { exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: /Участники|Расходы/ })).toHaveCount(0);
  await checkWidths(page);
  await page.goto("/shared/unknown-lab10-guest-link");
  await expect(page.getByRole("alert")).toHaveText("Поездка по этой ссылке недоступна");
});
