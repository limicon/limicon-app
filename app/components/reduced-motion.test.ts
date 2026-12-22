/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

const sheets = [
  "app/app.css",
  ...readdirSync("app/components").filter((name) => name.endsWith(".css")).map((name) => `app/components/${name}`),
];

/** A stylesheet's rules, each with the media query it's inside, if any. */
function rulesOf(css: string) {
  const rules: { media: string; selectors: string[]; body: string }[] = [];
  const walk = (text: string, media: string) => {
    for (let at = 0; at < text.length; ) {
      const open = text.indexOf("{", at);
      if (open < 0) return;
      let close = open + 1;
      for (let depth = 1; depth && close < text.length; close++) depth += text[close] === "{" ? 1 : text[close] === "}" ? -1 : 0;
      const head = text.slice(at, open).split(";").at(-1)!.trim();
      const body = text.slice(open + 1, close - 1);
      if (head.startsWith("@media")) walk(body, head);
      else if (!head.startsWith("@")) rules.push({ media, selectors: head.split(",").map((s) => s.trim()), body });
      at = close;
    }
  };
  walk(css.replace(/\/\*[\s\S]*?\*\//g, ""), "");
  return rules;
}

/** Whether every element `narrow` picks is one `wide` picks too: its parts are all there, in order, ending with the same one. */
function covers(wide: string, narrow: string) {
  const [parts, within] = [wide.split(/\s+/), narrow.split(/\s+/)];
  let found = 0;
  for (const part of within) if (part === parts[found]) found++;
  return found === parts.length && parts.at(-1) === within.at(-1);
}

test("an animation that never ends stops for people who ask for less motion", () => {
  const endless: string[] = [];
  const unstopped: string[] = [];
  for (const sheet of sheets) {
    const rules = rulesOf(readFileSync(sheet, "utf8"));
    const stops = rules.filter((r) => r.media.includes("prefers-reduced-motion: reduce") && /animation:\s*none/.test(r.body));
    // The same selector, later in the sheet: a looser one loses to the rule it's meant to stop, unless it's !important.
    const stopped = new Set(stops.flatMap((r) => r.selectors));
    const forced = stops.filter((r) => /animation:\s*none\s*!important/.test(r.body)).flatMap((r) => r.selectors);
    for (const rule of rules.filter((r) => !r.media.includes("no-preference") && /animation:[^;]*\binfinite\b/.test(r.body))) {
      for (const selector of rule.selectors) {
        endless.push(selector);
        if (!stopped.has(selector) && !forced.some((wide) => covers(wide, selector))) unstopped.push(`${sheet}: ${selector}`);
      }
    }
  }
  expect(endless.length).toBeGreaterThan(5);
  expect(unstopped).toEqual([]);
});
