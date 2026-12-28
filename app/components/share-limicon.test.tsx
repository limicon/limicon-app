// @vitest-environment happy-dom
import { expect, test } from "vitest";

import { sharePreview } from "../lib/share-preview";
import { plainToRichText } from "../lib/rich-text";
import { show } from "../test/dom";
import { openShare, ShareLimicon } from "./share-limicon";
import { ShareLink, SharePreviewCard, shareEmail } from "./share-link";

test("Share opens a pop-up with the site's link to copy", async () => {
  const { user, getByRole, queryByRole, findByText } = await show(<><button type="button" onClick={openShare}>Share</button><ShareLimicon /></>, { loads: { "/api/share": () => sharePreview({ name: "Limicon Next", teaser: "A month of open space", about: null, imageKey: null }) } });
  expect(queryByRole("dialog")).toBeNull();
  await user.click(getByRole("button", { name: "Share" }));
  expect(getByRole("dialog", { name: "Share Limicon with a friend" })).toBeTruthy();
  await findByText("A month of open space");
  const link = getByRole("textbox", { name: "Link to Limicon's website" }) as HTMLInputElement;
  expect(link.value).toBe(`${location.origin}/`);
  await user.click(getByRole("button", { name: "Copy link" }));
  expect(await navigator.clipboard.readText()).toBe(link.value);
  expect(getByRole("button", { name: "✓ Copied" })).toBeTruthy();
  await user.click(getByRole("button", { name: "Close" }));
  expect(queryByRole("dialog")).toBeNull();
});

test("the card and the email say only what the event says", async () => {
  const bare = sharePreview({ name: "Limicon Next", teaser: null, about: null, imageKey: null });
  const { container } = await show(<SharePreviewCard preview={bare} />);
  expect(container.textContent).toBe("How the link looks in most appsLimicon Next");
  expect(container.querySelector("img")!.getAttribute("src")).toBe("/logo-square.png");
  expect(shareEmail(bare)("https://limicon.example/")).toBe("https://limicon.example/");
  const full = sharePreview({ name: "Limicon Next", teaser: "A month of open space", about: plainToRichText("Come as you are"), imageKey: null });
  const email = await show(<ShareLink path="/" label="Link" subject={full.name} body={shareEmail(full)} />);
  expect(decodeURIComponent(email.getByRole("link", { name: "Email" }).getAttribute("href")!)).toBe(
    `mailto:?subject=Limicon Next&body=A month of open space\n\nCome as you are\n\n${location.origin}/`,
  );
});
