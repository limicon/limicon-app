import { describe, expect, it } from "vitest";

import { contactEmail, parseContact } from "./contact";

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

const filled = { name: "Ada Lovelace", email: " Ada@Example.com ", subject: "tech", message: "The schedule won't load." };

describe("parseContact", () => {
  it("accepts a filled form and tidies it", () => {
    const result = parseContact(form({ ...filled, name: "  Ada \n Lovelace " }));
    expect(result).toEqual({
      ok: true,
      value: { name: "Ada Lovelace", email: "ada@example.com", subject: "tech", message: "The schedule won't load." },
    });
  });

  it("requires every field", () => {
    const result = parseContact(form({}));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.errors).sort()).toEqual(["email", "message", "name", "subject"]);
  });

  it("refuses a subject that isn't one of the choices", () => {
    const result = parseContact(form({ ...filled, subject: "Buy now" }));
    expect(result.ok || result.errors.subject).toBe("Choose a subject.");
  });

  it("refuses an address that isn't one", () => {
    const result = parseContact(form({ ...filled, email: "ada" }));
    expect(result.ok || result.errors.email).toMatch(/such as/);
  });

  it("caps the message's length", () => {
    const result = parseContact(form({ ...filled, message: "x".repeat(5001) }));
    expect(result.ok || result.errors.message).toMatch(/under 5000/);
  });
});

describe("contactEmail", () => {
  const message = { name: 'Ada "the Countess" Lovelace', email: "ada@example.com", subject: "tech" as const, message: "Hello" };

  it("puts the chosen subject in the subject line", () => {
    expect(contactEmail(message, null).Subject).toBe("Contact Form: Tech & Accessibility");
  });

  it("goes to the team and replies to the sender", () => {
    const email = contactEmail(message, null);
    expect(email.To).toBe("team@limicon.org");
    expect(email.ReplyTo).toBe('"Ada the Countess Lovelace" <ada@example.com>');
  });

  it("names the signed-in account only when it differs from the typed address", () => {
    expect(contactEmail(message, "ada@example.com").TextBody).not.toContain("Signed in as");
    expect(contactEmail(message, "countess@example.com").TextBody).toContain("Signed in as: countess@example.com");
  });

  it("links to the inbox and copies replies to it", () => {
    const email = contactEmail(message, null, { url: "https://limicon.org/admin/inbox/t1", replyAddress: "abc+t1@inbound.postmarkapp.com" });
    expect(email.TextBody).toContain("inbox: https://limicon.org/admin/inbox/t1");
    expect(email.ReplyTo).toBe('"Ada the Countess Lovelace" <ada@example.com>, abc+t1@inbound.postmarkapp.com');
    expect(contactEmail(message, null, { url: "u", replyAddress: null }).ReplyTo).toBe('"Ada the Countess Lovelace" <ada@example.com>');
  });
});
