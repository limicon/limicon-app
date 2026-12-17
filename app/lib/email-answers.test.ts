import { describe, expect, test } from "vitest";

import { answersDoc, answersFile, fileName } from "./email-answers";

const form = {
  title: "Incident report from Ada, Mar 5, 2027",
  rows: [
    { question: "What happened?", answer: "Line one\nLine <two>" },
    { question: "Where?", answer: ["Community", "Other: a chat"] },
    { question: "Skipped", answer: null },
  ],
};

describe("answers in team emails", () => {
  test("follow the wording: a heading, each answered question in bold, each line its own paragraph", () => {
    const doc = answersDoc(form);
    expect(doc[0]).toEqual({ type: "horizontalRule" });
    expect(JSON.stringify(doc)).not.toContain("Skipped");
    expect(doc.filter((n) => n.type === "paragraph")).toHaveLength(6);
  });

  test("are attached as a web page, escaped, under a tidy name", () => {
    const file = answersFile(form, "Sent by Ada.");
    expect(file.Name).toBe("Incident report from Ada Mar 5 2027.html");
    expect(file.ContentType).toBe("text/html");
    const html = new TextDecoder().decode(Uint8Array.from(atob(file.Content), (c) => c.charCodeAt(0)));
    expect(html).toContain("<dd>Line &lt;two&gt;</dd>");
    expect(html).toContain("<dd>Other: a chat</dd>");
    expect(html).not.toContain("Skipped");
  });

  test("file names keep letters in any language", () => {
    expect(fileName("Session Host Feedback: Café / Circle")).toBe("Session Host Feedback Café Circle.html");
    expect(fileName("///")).toBe("Form.html");
  });
});
