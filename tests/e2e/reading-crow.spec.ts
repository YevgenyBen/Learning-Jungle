import { expect, test, type Page } from "@playwright/test";
import { gameRequests, gameState, waitForGame, type CrowState } from "./game";
import { isTouch, press } from "./helpers";

// The word-reading Game: the Player picks the sign with the pictured Word,
// and the crow flies there.

const menuEntry = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const sign = (page: Page, wordId: string) => page.locator(`[data-testid="choice"][data-word="${wordId}"]`);
const roundProgress = (page: Page) => page.getByRole("progressbar", { name: "סיבוב" });
const roundCelebration = (page: Page) => page.getByRole("dialog", { name: "כל הכבוד!" });

async function openGame(page: Page) {
  await page.goto("/games/reading-crow");
  await waitForGame(page, "reading-crow");
}

async function choosing(page: Page): Promise<CrowState> {
  await expect.poll(async () => (await gameState<CrowState>(page)).phase, { timeout: 10_000 }).toBe("choosing");
  return gameState<CrowState>(page);
}

test.describe("the word-reading Game", () => {
  test("opens from the Hebrew Subject Menu, and back returns to it", async ({ page }) => {
    await page.goto("/subjects/hebrew");
    await press(menuEntry(page, "עורב קורא"));
    await expect(page).toHaveURL(/\/games\/reading-crow$/);
    await waitForGame(page, "reading-crow");
    await expect(page.getByTestId("scene")).toBeVisible();

    await press(page.getByRole("button", { name: /חזרה/ }));
    await expect(page.getByRole("heading", { name: "עברית" })).toBeVisible();
  });

  test("opens straight from its address without errors, and leaving it is clean too", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await openGame(page);
    await expect(page.getByTestId("choice")).toHaveCount(3);
    await page.waitForTimeout(500);
    await press(page.getByRole("button", { name: /חזרה/ }));
    await page.setViewportSize({ width: 900, height: 500 });
    await page.waitForTimeout(300);
    expect(errors).toEqual([]);
  });

  test("shows the Picture, three Words, and the crow flies to the right one", async ({ page }) => {
    await openGame(page);
    const state = await choosing(page);
    await expect(page.getByTestId("picture-card")).toHaveAttribute("data-word", state.word.id);
    await expect(page.getByTestId("choice")).toHaveCount(3);
    // Nothing is said as the Picture appears.
    expect((await gameRequests(page)).filter((r) => r.kind === "say")).toEqual([]);

    const wrong = state.choices.find((c) => c.word.id !== state.word.id)!.word.id;
    await press(sign(page, wrong));
    await expect(sign(page, wrong)).toHaveAttribute("data-look", "rejected");
    expect((await gameState<CrowState>(page)).progress.completed).toBe(0);

    await press(sign(page, state.word.id));
    await expect(roundProgress(page)).toHaveAttribute("aria-valuenow", "1");
    await expect(page.getByTestId("celebration-sign")).toBeVisible();
    const crow = await gameState<CrowState>(page);
    const right = state.choices.find((c) => c.word.id === state.word.id)!;
    expect(crow.crow.x).toBeCloseTo(right.x, 0);
  });

  test("the arrow keys and Space pick a Word", async ({ page }) => {
    test.skip(isTouch(), "keys are checked on desktop");
    await openGame(page);
    const state = await choosing(page);
    const right = state.choices.findIndex((c) => c.word.id === state.word.id);
    await page.keyboard.press("Space");
    for (let i = 0; i < right; i++) await page.keyboard.press("ArrowLeft");
    await expect(sign(page, state.word.id)).toHaveAttribute("data-focused", "true");
    await page.keyboard.press("Space");
    await expect(roundProgress(page)).toHaveAttribute("aria-valuenow", "1");
  });

  test("a Round of eight can be played to its end with taps or clicks", async ({ page }) => {
    test.setTimeout(90_000);
    await openGame(page);
    for (let completed = 1; completed <= 8; completed++) {
      const state = await choosing(page);
      await press(sign(page, state.word.id));
      await expect(roundProgress(page)).toHaveAttribute("aria-valuenow", String(completed));
    }
    await expect(roundCelebration(page)).toBeVisible();
  });
});
