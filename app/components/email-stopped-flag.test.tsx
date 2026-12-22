// @vitest-environment happy-dom
import { expect, test, vi } from "vitest";

import type { StoppedEmail } from "~/lib/email-suppressions";
import { show } from "../test/dom";
import { EmailStoppedFlag } from "./email-stopped-flag";

const unsubscribed: StoppedEmail = { stream: "newsletters", reason: "unsubscribe" };
const spam: StoppedEmail = { stream: "newsletters", reason: "spam" };
const flag = (stopped: StoppedEmail[], canChange = true, answer?: () => unknown) =>
  show(<EmailStoppedFlag email="ada@x.org" person="Ada" stopped={stopped} canChange={canChange} />, { answer });

test("resubscribing needs a yes, starts on No, and says why if it fails", async () => {
  const { user, sent, getByRole, findByRole, queryByRole } = await flag([unsubscribed], true, () => ({ ok: false, problem: "Postmark didn't answer." }));
  await user.click(getByRole("button", { name: /Ada isn't getting some emails/ }));
  expect(document.activeElement).toBe(getByRole("button", { name: "No" }));
  await user.keyboard("{Enter}");
  expect(queryByRole("dialog")).toBeNull();
  expect(sent).toEqual([]);

  await user.click(getByRole("button", { name: /Ada isn't getting/ }));
  await user.click(getByRole("button", { name: "Yes" }));
  expect((await findByRole("alert")).textContent).toBe("Postmark didn't answer.");
  expect(sent).toEqual([{ method: "POST", path: "/admin/users/resubscribe", fields: [["email", "ada@x.org"], ["permission", "yes"]] }]);
});

test("someone who marked an email as spam can't be resubscribed, and only those allowed get the button", async () => {
  const marked = await flag([spam]);
  await marked.user.click(marked.getByRole("button", { name: /Ada isn't getting/ }));
  marked.getByText(/marked an email as spam, so Postmark won't send/);
  expect(marked.queryByRole("button", { name: "Yes" })).toBeNull();
  marked.unmount();
  expect((await flag([unsubscribed], false)).queryByRole("button")).toBeNull();
});
