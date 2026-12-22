import { expect, test, type Locator, type Page } from "@playwright/test";

import { giveTicket, newEmail, setName, signIn } from "./support";

/** Drags one thing onto another with the mouse, in steps, as a hand does. */
async function drag(page: Page, from: Locator, to: Locator) {
  await from.scrollIntoViewIfNeeded();
  const [a, b] = [(await from.boundingBox())!, (await to.boundingBox())!];
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + 6, b.y + 6, { steps: 12 });
  await page.mouse.up();
}

test("members drag their skills and projects into order, and link a project", async ({ page, request }) => {
  const ada = newEmail();
  await signIn(page, request, ada);
  await giveTicket(ada);
  await setName(ada, "Ada", "Arranger");
  await page.goto("/members/profile");
  await page.locator("html[data-hydrated]").waitFor();

  const skills = page.getByRole("list", { name: "Your skills" }).getByRole("listitem");
  await page.getByRole("textbox", { name: "Skills" }).fill("Weaving, Listening, Soil health");
  await page.getByRole("textbox", { name: "Skills" }).press("Enter");
  await expect(skills).toHaveCount(3);
  await drag(page, page.getByRole("button", { name: "Move Soil health", exact: true }), skills.first());
  await expect(skills.first()).toContainText("Soil health");
  // The arrow keys do the same.
  await page.getByRole("button", { name: "Move Weaving", exact: true }).press("ArrowRight");
  await expect(skills.last()).toContainText("Weaving");

  for (const [i, words] of ["Seed library", "River walks"].entries()) {
    await page.getByRole("button", { name: "Add a project" }).click();
    await page.getByLabel(`Project ${i + 1}: a few keywords`).fill(words);
  }
  await page.getByLabel(/^Link/).nth(1).fill("rivers.example.org/walks");
  await drag(page, page.getByRole("button", { name: "Move project 2", exact: true }), page.getByRole("button", { name: "Move project 1", exact: true }));
  await expect(page.getByLabel("Project 1: a few keywords")).toHaveValue("River walks");
  if (process.env.LOOK) await page.screenshot({ path: `${process.env.LOOK}/order.png` });

  await page.getByRole("button", { name: "Save profile" }).click();
  // Saving opens the profile, in the new order.
  await expect(page.getByRole("heading", { name: "Ada Arranger", level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: "Skills and interests" }).getByRole("listitem")).toHaveText(["Soil health", "Listening", "Weaving"]);
  await expect(page.getByRole("list", { name: "Project keywords" })).toHaveText(["River walks", "Seed library"]);
  await expect(page.getByRole("link", { name: /Explore this project: rivers\.example\.org/ })).toHaveAttribute("href", "https://rivers.example.org/walks");
});
