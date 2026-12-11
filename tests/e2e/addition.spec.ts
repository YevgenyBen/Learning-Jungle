import { expect, test, type Page } from "@playwright/test";
import { gameRequests, gameState, waitForGame, type TigerState } from "./game";
import { isTouch, press } from "./helpers";

// The addition Game: an addition Question, and the tiger leaps onto the
// sum the Player picks.

const menuEntry = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const choice = (page: Page, value: number) => page.locator(`[data-testid="choice"][data-value="${value}"]`);
const roundProgress = (page: Page) => page.getByRole("progressbar", { name: "סיבוב" });
const roundCelebration = (page: Page) => page.getByRole("dialog", { name: "כל הכבוד!" });

async function openGame(page: Page) {
  await page.goto("/games/addition");
  await waitForGame(page, "addition");
}

async function answering(page: Page): Promise<TigerState> {
  await expect.poll(async () => (await gameState<TigerState>(page)).phase, { timeout: 10_000 }).toBe("answering");
  return gameState<TigerState>(page);
}

test.describe("the addition Game", () => {
  test("opens from the Math Subject Menu, and back returns to it", async ({ page }) => {
    await page.goto("/subjects/math");
    await press(menuEntry(page, "חיבור"));
    await expect(page).toHaveURL(/\/games\/addition$/);
    await waitForGame(page, "addition");
    await expect(page.getByTestId("scene")).toBeVisible();

    await press(page.getByRole("button", { name: /חזרה/ }));
    await expect(page.getByRole("heading", { name: "חשבון" })).toBeVisible();
  });

  test("opens straight from its address without errors", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await openGame(page);
    await expect(page.getByTestId("question")).toBeVisible();
    await page.waitForTimeout(500);
    expect(errors).toEqual([]);
  });

  test("shows the Question with paws to count, reads it aloud, and a wrong pick costs nothing", async ({ page }) => {
    await openGame(page);
    const state = await answering(page);
    const { a, b } = state.question;
    await expect(page.getByTestId("question")).toContainText(`${a}+${b}=?`);
    await expect(page.getByTestId("paws-a").locator("svg")).toHaveCount(a);
    await expect(page.getByTestId("paws-b").locator("svg")).toHaveCount(b);
    const said = (await gameRequests(page)).flatMap((r) => (r.kind === "say" ? [r.item.id] : []));
    expect(said.slice(0, 3)).toEqual([`number-${a}`, "math-plus", `number-${b}`]);

    const wrong = state.choices.find((c) => c.value !== state.sum)!.value;
    await press(choice(page, wrong));
    await expect(choice(page, wrong)).toHaveAttribute("data-look", "rejected");
    await answering(page);
    expect((await gameState<TigerState>(page)).progress.completed).toBe(0);

    await press(choice(page, state.sum));
    await expect(roundProgress(page)).toHaveAttribute("aria-valuenow", "1");
    await expect(page.getByTestId("answer")).toHaveText(String(state.sum));
  });

  test("picks the sum with the arrow keys and Space", async ({ page }) => {
    test.skip(isTouch(), "keys are checked on desktop");
    await openGame(page);
    const state = await answering(page);
    const right = state.choices.findIndex((c) => c.value === state.sum);
    await page.keyboard.press("Space");
    for (let i = 0; i < right; i++) await page.keyboard.press("ArrowLeft");
    await expect(choice(page, state.sum)).toHaveAttribute("data-focused", "true");
    await page.keyboard.press("Space");
    await expect(roundProgress(page)).toHaveAttribute("aria-valuenow", "1");
  });

  test("a Round of eight can be played to its end with taps or clicks", async ({ page }) => {
    await openGame(page);
    for (let completed = 1; completed <= 8; completed++) {
      const state = await answering(page);
      await press(choice(page, state.sum));
      await expect(roundProgress(page)).toHaveAttribute("aria-valuenow", String(completed));
    }
    await expect(roundCelebration(page)).toBeVisible();
  });
});
