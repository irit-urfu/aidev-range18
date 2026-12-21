import { randomUUID } from "node:crypto";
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

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Электронная почта").fill(email);
  await page.getByLabel("Пароль").fill(password);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Мои поездки" })).toBeVisible();
}

async function prepareTrip(request: APIRequestContext) {
  const headers = { origin: demoOrigin };
  const catalog = await request.get("/api/v1/catalog/cities");
  expect(catalog.ok()).toBe(true);
  const { cities } = await catalog.json() as { cities: { id: string; name: string }[] };
  const city = cities.find(({ name }) => name === "Казань");
  expect(city).toBeDefined();
  const created = await request.post("/api/v1/trips", {
    headers: { ...headers, "idempotency-key": randomUUID() },
    data: { cityId: city!.id, startDate: "2027-06-12", endDate: "2027-06-14" },
  });
  expect(created.status()).toBe(201);
  const { trip } = await created.json() as { trip: { id: string; version: string } };
  return trip;
}

test("С-1, С-4, С-5: поездка, план, состав, расчёты и удаление", async ({ page, request }) => {
  const ownerEmail = "mvp-owner@example.test";
  const memberEmail = "mvp-member@example.test";
  await prepareAccount(request, ownerEmail, "Анна");
  await prepareAccount(request, memberEmail, "Михаил");
  await login(page, ownerEmail);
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
  await plan.getByLabel("Место").selectOption({ label: "Озеро Кабан" });
  await plan.getByRole("button", { name: "Добавить в план" }).click();
  await expect(plan.getByRole("listitem").filter({ hasText: "Озеро Кабан" })).toBeVisible();
  await page.goto("/trips");
  await page.getByRole("link", { name: "Казань", exact: true }).click();
  const lake = plan.getByRole("listitem").filter({ hasText: "Озеро Кабан" });
  await lake.getByRole("button", { name: "Выше" }).click();
  await expect(plan.getByRole("listitem").first()).toContainText("Озеро Кабан");
  await lake.getByRole("button", { name: "Удалить из плана" }).click();
  await expect(lake).toHaveCount(0);
  await expect(plan.getByRole("listitem").first()).toContainText("Казанский кремль");
  await checkWidths(page);

  await page.getByRole("tab", { name: "Участники" }).click();
  const roster = page.getByRole("tabpanel", { name: "Участники" });
  await roster.getByLabel("Как добавить").selectOption("account");
  await roster.getByLabel("Электронная почта").fill("unknown-mvp@example.test");
  await roster.getByRole("button", { name: "Добавить участника" }).click();
  await expect(page.getByRole("alert")).toContainText("Подтверждённый аккаунт с этой почтой не найден");
  await expect(roster.getByLabel("Электронная почта")).toHaveAccessibleDescription("Подтверждённый аккаунт с этой почтой не найден");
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
  await roster.getByRole("button", { name: "Снять подтверждение" }).click();
  await expect(roster.getByText("Состав открыт", { exact: true })).toBeVisible();
  await expect(roster.getByRole("listitem").filter({ hasText: "Михаил" })).toBeVisible();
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

test("С-3: подготовленная ссылка показывает пустой день и обновлённый план", async ({ page, request }) => {
  const opened = await page.goto("/shared/lab10-kazan-public-plan");
  expect(opened?.headers()["referrer-policy"]).toBe("no-referrer");
  await expect(page.getByRole("heading", { name: "Казань", exact: true })).toBeVisible();
  await expect(page.getByText("Казанский кремль", { exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: /Участники|Расходы/ })).toHaveCount(0);
  await checkWidths(page);
  await page.getByLabel("День").selectOption("2027-06-13");
  await expect(page.getByText("На этот день пока ничего не запланировано")).toBeVisible();

  const origin = { origin: demoOrigin };
  const loginResponse = await request.post("/api/v1/auth/login", {
    headers: origin, data: { email: "anna.demo@example.test", password },
  });
  expect(loginResponse.ok()).toBe(true);
  const { trips } = await (await request.get("/api/v1/trips")).json() as { trips: { trip: { id: string; version: string } }[] };
  const trip = trips[0].trip;
  const { places } = await (await request.get("/api/v1/trips/" + trip.id + "/places")).json() as { places: { id: string; name: string }[] };
  const lake = places.find(({ name }) => name === "Озеро Кабан");
  expect(lake).toBeDefined();
  const added = await request.post("/api/v1/trips/" + trip.id + "/plan/entries", {
    headers: { ...origin, "x-trip-version": trip.version, "idempotency-key": randomUUID() },
    data: { placeId: lake!.id, date: "2027-06-13" },
  });
  expect(added.status()).toBe(201);
  await page.reload();
  await page.getByLabel("День").selectOption("2027-06-13");
  await expect(page.getByText("Озеро Кабан", { exact: true })).toBeVisible();
  await page.goto("/shared/unknown-lab10-guest-link");
  await expect(page.getByRole("alert")).toHaveText("Поездка по этой ссылке недоступна");
});

test("С-1б: обратный диапазон объясняется у поля окончания", async ({ page, request }) => {
  const email = "mvp-dates@example.test";
  await prepareAccount(request, email, "Ольга");
  await login(page, email);
  await page.getByRole("link", { name: "Новая поездка" }).click();
  await page.getByLabel("Город").selectOption({ label: "Казань" });
  await page.getByLabel("Начало поездки").fill("2027-06-14");
  const end = page.getByLabel("Окончание поездки");
  await end.fill("2027-06-12");
  await page.getByRole("button", { name: "Создать поездку" }).click();
  await expect(end).toHaveAccessibleDescription("Окончание поездки должно быть не раньше начала");
  await expect(end).toHaveValue("2027-06-12");
});

test("С-1б и С-4а: переход к открытому составу и выход участника", async ({ page, request }) => {
  const creatorEmail = "mvp-leave-owner@example.test";
  const participantEmail = "mvp-leave-member@example.test";
  await prepareAccount(request, creatorEmail, "Ирина");
  await prepareAccount(request, participantEmail, "Олег");
  await login(page, creatorEmail);
  const trip = await prepareTrip(page.request);
  const added = await page.request.post("/api/v1/trips/" + trip.id + "/roster/members", {
    headers: { origin: demoOrigin, "x-trip-version": trip.version },
    data: { kind: "account", email: participantEmail },
  });
  expect(added.status()).toBe(201);
  const out = await page.request.post("/api/v1/auth/logout", { headers: { origin: demoOrigin } });
  expect(out.status()).toBe(204);
  await login(page, participantEmail);
  const tripPath = "/trips/" + trip.id;
  await page.goto(tripPath);
  await page.getByRole("tab", { name: "Расходы" }).click();
  const rosterLink = page.getByRole("button", { name: "Открыть участников" });
  await expect(rosterLink).toBeVisible();
  await rosterLink.click();
  await expect(page.getByRole("tab", { name: "Участники" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "Покинуть поездку" }).click();
  await expect(page.getByRole("heading", { name: "Мои поездки" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Казань", exact: true })).toHaveCount(0);
  await page.goto(tripPath);
  await expect(page.getByRole("heading", { name: "Поездка недоступна" })).toBeVisible();
});

test("Сбой чтения после записи плана не выдаётся за неудачную запись", async ({ page, request }) => {
  const email = "mvp-reload@example.test";
  await prepareAccount(request, email, "Людмила");
  await login(page, email);
  const trip = await prepareTrip(page.request);
  await page.goto("/trips/" + trip.id);
  const plan = page.getByRole("tabpanel", { name: "План" });
  await plan.getByLabel("Место").selectOption({ label: "Казанский кремль" });
  let failNextRead = true;
  await page.route("**/api/v1/trips/" + trip.id, async (route) => {
    if (failNextRead && route.request().method() === "GET") {
      failNextRead = false;
      await route.fulfill({ status: 503, json: { error: { code: "SERVICE_UNAVAILABLE" } } });
    } else {
      await route.continue();
    }
  });
  await plan.getByRole("button", { name: "Добавить в план" }).click();
  await expect(page.getByRole("alert")).toContainText("Изменения сохранены");
  await expect(plan.getByRole("button", { name: "Добавить в план" })).toBeDisabled();
  await page.getByRole("button", { name: "Обновить" }).click();
  await expect(plan.getByRole("listitem").filter({ hasText: "Казанский кремль" })).toHaveCount(1);
});

test("Точные доли · ошибка, сохранение, обновление и возврат к равным", async ({ page, request }) => {
  const email = "split@example.test";
  await prepareAccount(request, email, "Анна");
  await login(page, email);
  const trip = await prepareTrip(page.request);
  await page.goto("/trips/" + trip.id);
  await page.getByRole("tab", { name: "Участники" }).click();
  const roster = page.getByRole("tabpanel", { name: "Участники" });
  await roster.getByLabel("Как добавить").selectOption("named");
  await roster.getByLabel("Имя участника").fill("Лена");
  await roster.getByRole("button", { name: "Добавить участника" }).click();
  await expect(roster.getByRole("listitem").filter({ hasText: "Лена" })).toBeVisible();
  await roster.getByRole("button", { name: "Подтвердить состав" }).click();
  await expect(roster.getByText("Состав подтверждён", { exact: true })).toBeVisible();
  const tab = page.getByRole("tab", { name: "Расходы" });
  await tab.click();
  const panel = page.getByRole("tabpanel", { name: "Расходы" });
  await panel.getByText("Добавить расход").click();
  await panel.getByLabel("Название расхода").fill("Билеты");
  await panel.getByLabel("Сумма, ₽").fill("1000");
  const mode = panel.getByLabel("Как разделить");
  await expect(mode).toHaveValue("equal");
  await mode.selectOption("exact");
  await checkWidths(page);
  await panel.getByLabel("Доля Анна").fill("700");
  const lena = panel.getByLabel("Доля Лена");
  await lena.fill("299,99");
  const save = panel.getByText("Сохранить расход");
  await save.click();
  await expect(panel.getByText("Сумма долей должна совпадать с суммой расхода")).toBeVisible();
  await expect(panel.getByText("Пока нет расходов")).toBeVisible();
  await lena.fill("300");
  await save.click();
  await expect(panel.getByText("Лена → Анна · 300,00 ₽")).toBeVisible();
  await page.reload();
  await tab.click();
  await expect(panel.getByText("Анна · 700,00 ₽", { exact: true })).toBeVisible();
  await panel.getByText("Изменить расход").click();
  await expect(mode).toHaveValue("exact");
  await expect(lena).toHaveValue("300,00");
  await mode.selectOption("equal");
  await save.click();
  await expect(panel.getByText("Лена → Анна · 500,00 ₽")).toBeVisible();
  await panel.getByText("Изменить расход").click();
  await mode.selectOption("exact");
  await lena.fill("123,45");
  await mode.selectOption("equal");
  await mode.selectOption("exact");
  await expect(lena).toHaveValue("123,45");
  const member = panel.getByRole("checkbox", { name: "Лена" });
  await member.uncheck();
  await expect(lena).toHaveCount(0);
  await member.check();
  await expect(lena).toHaveValue("123,45");
});
