import { describe, expect, test } from "vitest";

import { audienceLabel, becauseLine, campaignMessage, checkCampaign, chunk, rate, UNSUBSCRIBE_PLACEHOLDER } from "./campaigns";
import { plainToRichText } from "./rich-text";

const form = (values: Record<string, string>) => new Map(Object.entries(values));

describe("campaigns", () => {
  test("check the group, subject and email", () => {
    expect(checkCampaign(form({ audience: "nobody", subject: " ", body: "" }))).toEqual({
      ok: false,
      errors: { audience: "Choose who the email goes to.", subject: "Give the email a subject.", body: "Write the email first." },
    });
    const body = JSON.stringify(plainToRichText("Hello"));
    expect(checkCampaign(form({ audience: "hosts", subject: "  News   today ", body }))).toEqual({
      ok: true,
      value: { audience: "hosts", subject: "News today", body: plainToRichText("Hello") },
    });
  });

  test("name groups tied to this Limicon with its year", () => {
    expect(audienceLabel("ticket_holders", 2027)).toBe("Ticket holders, Limicon 2027");
    expect(audienceLabel("mailing_list", 2027)).toBe("Mailing list");
    expect(becauseLine("hosts", 2027)).toBe("You're getting this email because you're hosting a session at Limicon 2027.");
  });

  test("each person's message fills in their name and ends with the unsubscribe note and Postmark's link", () => {
    const message = campaignMessage(
      { campaignId: "c1", subject: "For {first name}", body: plainToRichText("Hi {first name} <3"), because: becauseLine("members", null), origin: "https://limicon.org" },
      { email: "ada@example.org", profileId: null, firstName: "Ada" },
    );
    expect(message).toMatchObject({ To: "ada@example.org", From: "Limicon <team@limicon.org>", Subject: "For Ada", Metadata: { campaign: "c1" } });
    expect(message.HtmlBody).toContain("Hi Ada &lt;3");
    expect(message.HtmlBody).toContain(`href="${UNSUBSCRIBE_PLACEHOLDER}"`);
    expect(message.HtmlBody).toContain("you have a Limicon account");
    expect(message.HtmlBody!.indexOf("Unsubscribe</a>")).toBeLessThan(message.HtmlBody!.indexOf("</body>"));
    expect(message.TextBody).toContain(`unsubscribe here: ${UNSUBSCRIBE_PLACEHOLDER}`);
    const noName = campaignMessage({ campaignId: "c1", subject: "x", body: plainToRichText("Hi {first name}"), because: "", origin: "" }, { email: "a@b.c", profileId: null, firstName: " " });
    expect(noName.TextBody).toMatch(/^Hi there/);
  });

  test("split into batches and show rates", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(rate(1, 3)).toBe("33%");
    expect(rate(0, 0)).toBe("–");
  });
});
