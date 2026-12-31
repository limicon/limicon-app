import { describe, expect, it } from "vitest";

import { chooseSort } from "./list-sort";

describe("chooseSort", () => {
  const sorts = ["name", "joined", "updated"] as const;

  it.each([
    { when: "nothing asked or saved", asked: null, saved: null, sort: "name", isNew: false },
    { when: "nothing asked", asked: null, saved: "joined", sort: "joined", isNew: false },
    { when: "a saved sort the list no longer has", asked: null, saved: "height", sort: "name", isNew: false },
    { when: "a first choice", asked: "joined", saved: null, sort: "joined", isNew: true },
    { when: "a changed choice", asked: "name", saved: "joined", sort: "name", isNew: true },
    { when: "the same choice", asked: "joined", saved: "joined", sort: "joined", isNew: false },
    { when: "an unknown sort", asked: "height", saved: "joined", sort: "name", isNew: false },
    { when: "an empty sort", asked: "", saved: "joined", sort: "joined", isNew: false },
  ])("opens by $sort for $when", ({ asked, saved, sort, isNew }) => {
    expect(chooseSort(sorts, asked, saved)).toEqual({ sort, isNew });
  });
});
