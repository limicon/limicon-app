// @vitest-environment happy-dom
import { expect, test, vi } from "vitest";

import { ORIGINAL_WORDING } from "~/lib/registration-wording";

import { show } from "../test/dom";
import { Payment, RegistrationProgressBar } from "./registration-steps";

const tier = { id: 1, name: "Supporter", priceCents: 10_000 };
const half = { code: "HALF", kind: "percent" as const, value: 50 };
const payment = (props: Partial<Parameters<typeof Payment>[0]> = {}, answer?: () => unknown) =>
  show(<Payment wording={ORIGINAL_WORDING} tier={tier} selling error={null} coupon={null} couponError={null} cancelled={false} processing={false} guest={false} {...props} />, { answer });

test("the steps done link back until everything's paid, and the one they're on doesn't", async () => {
  const links = (page: Awaited<ReturnType<typeof show>>) => page.queryAllByRole("link").map((link) => link.getAttribute("href"));
  const paying = await show(<RegistrationProgressBar current="questions" reached="payment" />);
  expect(links(paying)).toEqual(["/tickets?step=contact", "/tickets?step=tickets", "/tickets?step=payment"]);
  expect(paying.container.querySelector("[aria-current=step]")!.textContent).toContain("Questions");
  paying.unmount();
  expect(links(await show(<RegistrationProgressBar current="connect" reached="connect" guest paid />))).toEqual([]);
});

test("someone with a free ticket sees no ticket or payment step", async () => {
  const { container } = await show(<RegistrationProgressBar current="contact" reached="contact" comp />);
  // The words alone: the bubbles beside them are hidden from screen readers.
  expect([...container.querySelectorAll("li")].map((li) => [...li.querySelectorAll("span")].map((span) => span.textContent).join(""))).toEqual(["Contact info", "Questions", "Agreements"]);
});

test("Enter in the coupon box applies the code rather than checking out", async () => {
  const { user, sent, getByRole } = await payment();
  await user.type(getByRole("textbox", { name: /Coupon code/ }), "half{Enter}");
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect(new Map(sent[0]!.fields).get("intent")).toBe("coupon");
  expect(new Map(sent[0]!.fields).get("coupon")).toBe("half");
});

test("an applied code shows its price until it's edited, however it's capitalized", async () => {
  const { user, getByRole, getByText, queryByText } = await payment({ coupon: half });
  getByText("$50");
  const box = getByRole("textbox", { name: /Coupon code/ });
  await user.type(box, "X");
  expect(queryByText("$50")).toBeNull();
  await user.clear(box);
  await user.type(box, " half");
  getByText("$50");
});

test("checking out can't be pressed twice", async () => {
  const { user, sent, getByRole, findByRole } = await payment({}, () => new Promise(() => {}));
  await user.click(getByRole("button", { name: "Continue to payment" }));
  const going = await findByRole("button", { name: "Opening checkout…" }) as HTMLButtonElement;
  expect(going.disabled).toBe(true);
  await user.click(going);
  expect(sent).toHaveLength(1);
});

test("a payment still processing, or sales not open yet, offers nothing to pay with", async () => {
  const processing = await payment({ processing: true });
  processing.getByText(/no need to pay again/);
  expect(processing.queryByRole("button")).toBeNull();
  processing.unmount();
  const closed = await payment({ selling: false });
  closed.getByText(/Ticket sales aren't open yet/);
  expect(closed.queryByRole("button")).toBeNull();
});

test("only someone without an account has an email to connect, and hears that Stripe asks for one too", async () => {
  const bar = await show(<RegistrationProgressBar current="contact" reached="contact" guest />);
  bar.getByText("Connect your email");
  bar.unmount();
  const own = await payment();
  expect(own.queryByText(/Stripe asks for an email/)).toBeNull();
  own.unmount();
  (await payment({ guest: true })).getByText(/Stripe asks for an email/);
});
