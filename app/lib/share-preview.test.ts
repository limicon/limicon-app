import { expect, test } from "vitest";

import { DESCRIPTION_MAX, sharePreview, shareTags } from "./share-preview";
import { plainToRichText } from "./rich-text";

const imageKey = "3f2a1b4c-0000-4000-8000-000000000001.jpg";
const event = { name: "Limicon 2027", teaser: "A month of open space", about: plainToRichText("Come as you are.\nBring a question."), imageKey };

test("the teaser is the headline, with About under it and the event's image", () => {
  expect(sharePreview(event)).toEqual({
    name: "Limicon 2027",
    title: "A month of open space",
    description: "Come as you are. Bring a question.",
    image: `/media/${imageKey}`,
    wide: true,
  });
});

test("an event that isn't filled in has its name and Limicon's logo, and no made-up text", () => {
  const plain = { name: "Limicon", title: "Limicon", description: null, image: "/logo-square.png", wide: false };
  expect(sharePreview(null)).toEqual(plain);
  expect(sharePreview({ name: " ", teaser: "", about: null, imageKey: "../secret.pdf" })).toEqual(plain);
  expect(sharePreview({ ...event, teaser: null }).title).toBe("Limicon 2027");
});

test("a long About is cut at a word", () => {
  const { description } = sharePreview({ ...event, about: plainToRichText("regenerative ".repeat(100)) });
  expect(description!.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
  expect(description).toMatch(/regenerative…$/);
});

test("its tags hold whole addresses", () => {
  const tags = shareTags(sharePreview(event), "https://limicon.example");
  expect(tags).toContainEqual({ property: "og:url", content: "https://limicon.example/" });
  expect(tags).toContainEqual({ property: "og:image", content: `https://limicon.example/media/${imageKey}` });
  expect(tags).toContainEqual({ name: "twitter:card", content: "summary_large_image" });
  const bare = shareTags(sharePreview(null), "https://limicon.example");
  expect(bare).toContainEqual({ name: "twitter:card", content: "summary" });
  expect(bare).toContainEqual({ property: "og:image", content: "https://limicon.example/logo-square.png" });
  expect(JSON.stringify(bare)).not.toContain("description");
});
