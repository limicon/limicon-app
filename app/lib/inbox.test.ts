import { describe, expect, test } from "vitest";

import {
  ADMIN_TOPIC,
  checkBasicAuth,
  composeTopics,
  forwardBody,
  htmlToText,
  listDate,
  mergeRecipients,
  parseCompose,
  parseFolder,
  parseForward,
  parseInbound,
  parseReply,
  quoteIntro,
  quoteMessage,
  replyAddress,
  replySubject,
  snippet,
  startingBody,
  startingDoc,
  threadStatus,
  topicLabel,
} from "./inbox";
import { plainToRichText } from "./rich-text";

const form = (values: Record<string, string>) => ({ get: (key: string) => values[key] ?? null });
/** The editor's hidden field for some plain text. */
const doc = (text: string) => JSON.stringify(plainToRichText(text));

describe("a thread's status", () => {
  test("needs attention until someone owns it and has opened it, then is read, or replied", () => {
    expect(threadStatus({ assignedTo: null, readAt: null, repliedAt: null })).toBe("unread");
    expect(threadStatus({ assignedTo: null, readAt: new Date(), repliedAt: null })).toBe("unread");
    expect(threadStatus({ assignedTo: "sam", readAt: null, repliedAt: null })).toBe("unread");
    expect(threadStatus({ assignedTo: "sam", readAt: new Date(), repliedAt: null })).toBe("read");
    expect(threadStatus({ assignedTo: null, readAt: null, repliedAt: new Date() })).toBe("replied");
  });
});

describe("topics and folders", () => {
  test("name the contact form's subjects and everything else", () => {
    expect(topicLabel("tech")).toBe("Tech & Accessibility");
    expect(topicLabel("other")).toBe("Other emails");
    expect(topicLabel("nonsense")).toBe("Other emails");
    expect(parseFolder("sent")).toBe("sent");
    expect(parseFolder("spam")).toBe("inbox");
    expect(parseFolder(null)).toBe("inbox");
  });
});

describe("replies", () => {
  test("add Re: once, start with the signature and quote the message", () => {
    expect(replySubject("Contact Form: Tech & Accessibility")).toBe("Re: Contact Form: Tech & Accessibility");
    expect(replySubject("RE: hello")).toBe("RE: hello");
    expect(startingBody("Lauren\nLimicon")).toBe("\n\nLauren\nLimicon");
    expect(startingBody("  ")).toBe("");
    expect(quoteMessage({ fromName: "Ada", fromEmail: "ada@example.org", createdAt: new Date("2026-12-01T15:00:00Z"), body: "Hi\n\nThere" }))
      .toBe("On Dec 1, 2026, 3:00 PM UTC, Ada <ada@example.org> wrote:\n> Hi\n>\n> There");
  });

  test("come back through the inbound address's mailbox hash", () => {
    expect(replyAddress("abc123@inbound.postmarkapp.com", "tok")).toBe("abc123+tok@inbound.postmarkapp.com");
    expect(replyAddress("nonsense", "tok")).toBeNull();
  });

  test("need text to send but not to save", () => {
    expect(parseReply(form({ body: doc("  ") }), true)).toMatchObject({ ok: false, error: "Write a reply." });
    expect(parseReply(form({ body: "" }), false)).toEqual({ ok: true, body: "", bodyRich: null });
    expect(parseReply(form({ body: doc("a\nb") }), true)).toEqual({ ok: true, body: "a\nb", bodyRich: plainToRichText("a\nb") });
    expect(parseReply(form({ body: "not json" }), false)).toEqual({ ok: true, body: "", bodyRich: null });
  });

  test("keep their formatting, and the words for the plain-text part", () => {
    const bold = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hi", marks: [{ type: "bold" }] }] }] };
    expect(parseReply(form({ body: JSON.stringify(bold) }), true)).toEqual({ ok: true, body: "Hi", bodyRich: bold });
    expect(parseReply(form({ body: doc("x".repeat(20001)) }), false)).toMatchObject({ ok: false, error: expect.stringContaining("under") });
  });

  test("start with room to write over the signature", () => {
    expect(startingDoc("Lauren")).toEqual(plainToRichText("\n\nLauren"));
    expect(quoteIntro({ fromName: null, fromEmail: "ada@example.org", createdAt: new Date("2026-12-01T15:00:00Z") })).toBe("On Dec 1, 2026, 3:00 PM UTC, ada@example.org wrote:");
  });
});

describe("a new email", () => {
  test("needs every field to send, and only valid ones to save", () => {
    expect(parseCompose(form({}), true)).toMatchObject({ ok: false, errors: { to: "Enter who it's to.", subject: "Enter a subject.", body: "Write a message." } });
    expect(parseCompose(form({}), false)).toEqual({ ok: true, value: { to: "", subject: "", topic: "other", body: "", bodyRich: null } });
    expect(parseCompose(form({ to: "nope" }), false)).toMatchObject({ ok: false, errors: { to: expect.any(String) } });
    expect(parseCompose(form({ to: " Ada@Example.org ", subject: "Hi  there", topic: "tech", body: doc("Hello") }), true))
      .toEqual({ ok: true, value: { to: "ada@example.org", subject: "Hi there", topic: "tech", body: "Hello", bodyRich: plainToRichText("Hello") } });
    expect(parseCompose(form({ topic: "made-up" }), false)).toMatchObject({ value: { topic: "other" } });
  });

  test("only an admin is offered Admin or can file under it; anyone else is refused, not filed elsewhere", () => {
    expect(composeTopics(true).map((t) => t.value)).toContain(ADMIN_TOPIC);
    expect(composeTopics(false).map((t) => t.value)).not.toContain(ADMIN_TOPIC);
    expect(topicLabel(ADMIN_TOPIC)).toBe("Admin");
    expect(parseCompose(form({ topic: "admin" }), false, { isAdmin: true })).toMatchObject({ ok: true, value: { topic: "admin" } });
    expect(parseCompose(form({ topic: "admin" }), false)).toMatchObject({ ok: false, errors: { topic: expect.any(String) } });
  });

  test("takes a group's name in place of an address", () => {
    const group = { name: "Limicon Organizing Team" };
    expect(parseCompose(form({ to: "limicon organizing team" }), false, { group })).toMatchObject({ ok: true, value: { to: group.name } });
    expect(parseForward(form({ toEmail: "limicon organizing team" }), [], group)).toMatchObject({ ok: true, to: { email: group.name } });
    expect(parseCompose(form({ to: "limicon organizing team" }), false)).toMatchObject({ ok: false, errors: { to: expect.any(String) } });
  });
});

describe("forwarding", () => {
  const admins = [{ id: "a1" }, { id: "a2" }];
  test("goes to one admin or one address", () => {
    expect(parseForward(form({ toAdmin: "a2", note: " FYI " }), admins)).toEqual({ ok: true, to: { profileId: "a2" }, note: "FYI" });
    expect(parseForward(form({ toEmail: "Bo@Example.org" }), admins)).toEqual({ ok: true, to: { email: "bo@example.org" }, note: "" });
    expect(parseForward(form({ toAdmin: "zz" }), admins)).toMatchObject({ ok: false });
    expect(parseForward(form({ toAdmin: "a1", toEmail: "bo@example.org" }), admins)).toMatchObject({ ok: false });
    expect(parseForward(form({}), admins)).toMatchObject({ ok: false });
    expect(parseForward(form({ toEmail: "nope" }), admins)).toMatchObject({ ok: false });
  });

  test("emails the note and the whole conversation", () => {
    const body = forwardBody("See below", { subject: "Help" }, [
      { fromName: "Ada", fromEmail: "ada@example.org", toEmail: "team@limicon.org", createdAt: new Date("2026-12-01T15:00:00Z"), body: "Question" },
    ]);
    expect(body).toBe("See below\n\n---------- Forwarded conversation ----------\nSubject: Help\n\nFrom: Ada <ada@example.org>\nDate: Dec 1, 2026, 3:00 PM UTC\nTo: team@limicon.org\n\nQuestion");
  });
});

describe("inbound email", () => {
  const token = "3f2a0000-0000-4000-8000-000000000001";
  test("reads the sender, reply text and thread token", () => {
    expect(parseInbound({ MessageID: "m1", FromFull: { Email: "Ada@Example.org", Name: "Ada  L" }, Subject: "Re: Hi", TextBody: "full", StrippedTextReply: "just the reply", MailboxHash: token.toUpperCase() }))
      .toEqual({ messageId: "m1", fromName: "Ada L", fromEmail: "ada@example.org", subject: "Re: Hi", body: "just the reply", token, fromTeam: false });
  });

  const signed = [{ Name: "X-Spam-Tests", Value: "DKIM_SIGNED,DKIM_VALID,DKIM_VALID_AU,SPF_PASS" }];

  test("takes team@ as the team only with its own domain's signature", () => {
    const from = (Headers: unknown) => parseInbound({ From: "team@limicon.org", TextBody: "Approved", Headers: Headers as typeof signed })!;
    expect(from(signed)).toMatchObject({ fromTeam: true, body: "Approved" });
    const forged = [undefined, [], [{ Name: "X-Spam-Tests", Value: "DKIM_SIGNED,DKIM_VALID,SPF_PASS" }], [{ Name: "Received-SPF", Value: "pass" }],
      [{ Name: "x-spam-tests", Value: "SPF_FAIL" }, ...signed], [null], "DKIM_VALID_AU"];
    for (const headers of forged) {
      const email = from(headers);
      expect(email.fromTeam, JSON.stringify(headers)).toBe(false);
      expect(email.body, JSON.stringify(headers)).toMatch(/^\[This says it's from team@limicon\.org, but we couldn't confirm that\..*\]\n\nApproved$/);
    }
    expect(parseInbound({ From: "ada@example.org", TextBody: "Hi", Headers: signed })).toMatchObject({ fromTeam: false, body: "Hi" });
  });

  test("falls back to the HTML as text, notes attachments, and knows team@", () => {
    const parsed = parseInbound({ From: "team@limicon.org", HtmlBody: "<p>Hi &amp; bye</p><script>x()</script>", Attachments: [{}, {}], MailboxHash: "not-a-token", Headers: signed });
    expect(parsed).toMatchObject({ fromTeam: true, token: null, subject: "(no subject)", messageId: null });
    expect(parsed!.body).toBe("Hi & bye\n\n[2 attachments not shown here: see team@ in Gmail.]");
    expect(parseInbound({ From: "nobody" })).toBeNull();
  });

  test("turns HTML into plain text", () => {
    expect(htmlToText("<div>One<br>Two</div><style>p{}</style><p>&lt;b&gt;</p>")).toBe("One\nTwo\n<b>");
    expect(htmlToText('<P class="x">One</P><BR/>Two<SCRIPT src="a">1 > 0</script>')).toBe("One\n\nTwo");
    expect(htmlToText("<style>never closed <b>Three</b> 1 < 2")).toBe("never closed Three 1 < 2");
  });

  test.each(["<", "<script>", "<style ", "</script", "<a <"])("reads an email made of %j without searching it over and over", (piece) => {
    const started = performance.now();
    htmlToText(piece.repeat(1_000_000 / piece.length));
    // Reading it once takes milliseconds; searching ahead from every piece takes minutes.
    expect(performance.now() - started).toBeLessThan(2000);
  });

  test("needs the shared secret", () => {
    const header = (user: string, pass: string) => `Basic ${btoa(`${user}:${pass}`)}`;
    expect(checkBasicAuth(header("postmark", "s3cret"), "s3cret")).toBe(true);
    expect(checkBasicAuth(header("postmark", "wrong!"), "s3cret")).toBe(false);
    expect(checkBasicAuth(header("postmark", "s3cret:x"), "s3cret")).toBe(false);
    expect(checkBasicAuth(null, "s3cret")).toBe(false);
    expect(checkBasicAuth("Basic !!!", "s3cret")).toBe(false);
  });
});

describe("the list", () => {
  test("shows the first words without quoted text", () => {
    expect(snippet("Thanks!\n\n> earlier\n> text\nBye")).toBe("Thanks! Bye");
    expect(snippet("x".repeat(200), 10)).toBe("xxxxxxxxx…");
  });

  test("dates today by time, this year by day, earlier in full", () => {
    const now = new Date("2026-12-15T18:00:00Z");
    expect(listDate(new Date("2026-12-15T14:05:00Z"), now, "America/Toronto")).toBe("9:05 AM");
    expect(listDate(new Date("2026-03-02T14:05:00Z"), now, "America/Toronto")).toBe("Mar 2");
    expect(listDate(new Date("2025-03-02T14:05:00Z"), now, "America/Toronto")).toBe("Mar 2, 2025");
  });
});

describe("the inbox's own emails", () => {
  test("come from team@, without a copy to Gmail, and bring replies back to the thread", async () => {
    const { outgoingEmail } = await import("./inbox");
    expect(outgoingEmail({ to: "ada@example.org", subject: "Re: Hi", body: "Yes", inboundAddress: "abc@inbound.postmarkapp.com", token: "t1" })).toEqual({
      From: "Limicon <team@limicon.org>",
      To: "ada@example.org",
      ReplyTo: "abc+t1@inbound.postmarkapp.com",
      Subject: "Re: Hi",
      TextBody: "Yes",
    });
    expect(outgoingEmail({ to: "a@b.co", subject: "s", body: "b", inboundAddress: null, token: "t1" }).ReplyTo).toBe("team@limicon.org");
    expect(outgoingEmail({ to: "a@b.co", subject: "s", body: "b", html: "<p>b</p>", inboundAddress: null, token: "t1" })).toMatchObject({ TextBody: "b", HtmlBody: "<p>b</p>" });
  });
});

describe("To box suggestions", () => {
  test("list an address once, as the member, with those starting with the words first", () => {
    const members = [{ name: "Bo Adams", email: "bo@example.org" }, { name: "Ada Lovelace", email: "ADA@example.org" }];
    const contacts = [{ name: "Ada again", email: "ada@example.org" }, { name: null, email: "adam@list.org" }, { name: "  ", email: "zed@list.org" }];
    expect(mergeRecipients("ada", members, contacts)).toEqual([
      { name: "Bo Adams", email: "bo@example.org", source: "member" },
      { name: "Ada Lovelace", email: "ada@example.org", source: "member" },
      { name: null, email: "adam@list.org", source: "mailing-list" },
      { name: null, email: "zed@list.org", source: "mailing-list" },
    ]);
    expect(mergeRecipients("lov", members, contacts, 1)).toEqual([{ name: "Ada Lovelace", email: "ada@example.org", source: "member" }]);
  });
});
