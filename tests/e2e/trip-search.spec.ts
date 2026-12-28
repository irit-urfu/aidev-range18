import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";

const origin = "https://127.0.0.1:4177";

async function registerAndSignIn(page: Page) {
  const email = `trip-search-${randomUUID()}@example.test`;
  const password = "TripSearch2027!";
  const registration = await page.request.post("/api/v1/auth/register", {
    headers: { origin },
    data: { name: "Тестовый путешественник", email, password },
  });
  expect(registration.status()).toBe(201);

  let token = "";
  await expect.poll(async () => {
    const response = await page.request.get("/__test/mail");
    expect(response.ok()).toBeTruthy();
    const messages: { to: string; url: string }[] = await response.json();
    const message = messages.find(({ to }) => to === email);
    if (message) {
      const { hash } = new URL(message.url, origin);
      token = new URLSearchParams(hash.slice(1)).get("token") ?? "";
    }
    return token;
  }, { timeout: 10_000 }).not.toBe("");

  const confirmation = await page.request.post("/api/v1/auth/confirm-email", {
    headers: { origin },
    data: { token },
  });
  expect(confirmation.status()).toBe(204);

  await page.goto("/login");
  await page.getByLabel("Электронная почта", { exact: true }).fill(email);
  await page.getByLabel("Пароль", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Мои поездки", level: 1 })).toBeVisible();
}

async function createTrip(page: Page, cityId: string, startDate: string, endDate: string) {
  const response = await page.request.post("/api/v1/trips", {
    headers: { origin, "idempotency-key": randomUUID() },
    data: { cityId, startDate, endDate },
  });
  expect(response.status()).toBe(201);
  const { trip }: { trip: { id: string } } = await response.json();
  return `/trips/${trip.id}`;
}

async function tabTo(page: Page, target: Locator) {
  for (let step = 0; step < 25; step++) {
    if (await target.evaluate((element) => element === document.activeElement)) {
      return;
    }
    await page.keyboard.press("Tab");
  }
  await expect(target).toBeFocused();
}

test("P-01, P-02, P-04: поиск города, восстановление списка и открытие поездки", async ({ page }) => {
  await registerAndSignIn(page);
  const response = await page.request.get("/api/v1/catalog/cities");
  expect(response.ok()).toBeTruthy();
  const { cities }: { cities: { id: string; name: string }[] } = await response.json();
  const kazan = cities.find(({ name }) => name === "Казань");
  const ekaterinburg = cities.find(({ name }) => name === "Екатеринбург");
  if (!kazan || !ekaterinburg) {
    throw new Error("В тестовом каталоге нужны Казань и Екатеринбург");
  }

  const firstKazan = await createTrip(page, kazan.id, "2027-06-12", "2027-06-14");
  const otherCity = await createTrip(page, ekaterinburg.id, "2027-06-18", "2027-06-20");
  const secondKazan = await createTrip(page, kazan.id, "2027-06-24", "2027-06-26");

  await page.reload();
  const cards = page.getByRole("link", { name: /^(Казань|Екатеринбург)$/ });
  const cardPaths = () => cards.evaluateAll((links) => links.map((link) => link.getAttribute("href")));
  await expect(cards).toHaveCount(3);
  await expect.poll(cardPaths).toEqual(expect.arrayContaining([firstKazan, otherCity, secondKazan]));
  const originalOrder = await cardPaths();
  const kazanOrder = originalOrder.filter((path) => path === firstKazan || path === secondKazan);

  const search = page.getByLabel("Город поездки", { exact: true });
  const clear = page.getByRole("button", { name: "Очистить поиск", exact: true });
  const noResults = page.getByText("По вашему запросу ничего не найдено", { exact: true });
  await expect(search).toBeVisible();
  await tabTo(page, search);

  const height = page.viewportSize()?.height ?? 900;
  const horizontalOverflow = () => page.evaluate(() => {
    const viewport = document.documentElement;
    return Math.max(viewport.scrollWidth, document.body.scrollWidth) - viewport.clientWidth;
  });
  for (const width of [320, 375, 768, 1024, 1440, 1920]) {
    await test.step(`Список и поиск без совпадений при ширине ${width} px`, async () => {
      await page.setViewportSize({ width, height });
      await expect(search).toBeVisible();
      await expect.poll(cardPaths).toEqual(originalOrder);
      await expect.poll(horizontalOverflow).toBeLessThanOrEqual(0);

      await search.fill("Осло");
      await expect(noResults).toBeVisible();
      await expect(clear).toBeVisible();
      await expect(clear).toBeEnabled();
      await expect(cards).toHaveCount(0);
      await expect.poll(horizontalOverflow).toBeLessThanOrEqual(0);
      await search.fill("");
    });
  }

  await page.keyboard.type("  зАн  ");
  await expect.poll(cardPaths).toEqual(kazanOrder);

  await search.fill("Осло");
  await expect(noResults).toBeVisible();
  await expect(cards).toHaveCount(0);
  await expect(clear).toBeEnabled();

  await search.fill("ЕкАтеР");
  await expect.poll(cardPaths).toEqual([otherCity]);
  await expect(noResults).toBeHidden();

  await search.fill("Осло");
  await expect(noResults).toBeVisible();
  await tabTo(page, clear);
  await page.keyboard.press("Enter");
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await expect(noResults).toBeHidden();
  await expect.poll(cardPaths).toEqual(originalOrder);

  await page.keyboard.type("зАн");
  await expect.poll(cardPaths).toEqual(kazanOrder);
  await tabTo(page, cards.nth(1));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${origin}${kazanOrder[1]}`);
  await expect(page.getByRole("heading", { name: "Казань", exact: true })).toBeVisible();
  const tripDates = kazanOrder[1] === firstKazan
    ? /^12\s+июня\s+2027\s+г\.\s*—\s*14\s+июня\s+2027\s+г\.$/
    : /^24\s+июня\s+2027\s+г\.\s*—\s*26\s+июня\s+2027\s+г\.$/;
  await expect(page.getByText(tripDates)).toBeVisible();
});

test("P-03: в пустом списке поездок поле поиска отсутствует", async ({ page }) => {
  await registerAndSignIn(page);
  await expect(page.getByText("Пока нет поездок", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Город поездки", { exact: true })).toHaveCount(0);
});
