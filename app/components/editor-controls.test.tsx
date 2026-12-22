// @vitest-environment happy-dom
import { useState } from "react";
import { expect, test, vi } from "vitest";

import { show } from "../test/dom";
import { ColorField, NumberField } from "./editor-controls";
import type { ColorRef } from "~/lib/site-theme";

async function size(start = 40) {
  const heard = vi.fn();
  function Page() {
    const [value, setValue] = useState(start);
    return <NumberField label="Size" min={8} max={200} value={value} onChange={(n) => { heard(n); setValue(n); }} />;
  }
  const page = await show(<Page />);
  return { ...page, heard, input: page.getByRole("spinbutton", { name: "Size" }) as HTMLInputElement };
}

test("a number can be typed digit by digit, though its first digit alone is too small", async () => {
  const { user, input, heard } = await size();
  await user.clear(input);
  await user.type(input, "16");
  expect(input.value).toBe("16");
  expect(heard.mock.calls).toEqual([[16]]);
});

test("a number out of range becomes the nearest allowed one on leaving the box, and an empty box goes back", async () => {
  const { user, input, heard } = await size();
  await user.clear(input);
  await user.type(input, "900");
  await user.tab();
  expect(input.value).toBe("200");
  expect(heard).toHaveBeenLastCalledWith(200);
  await user.clear(input);
  await user.tab();
  expect(input.value).toBe("200");
});

test("a color is one of the theme's, any other, or none where that's allowed", async () => {
  const heard = vi.fn();
  function Page() {
    const [value, setValue] = useState<ColorRef | null>("#336699");
    return <ColorField label="Fill" value={value} allowNone onChange={(c) => { heard(c); setValue(c); }} />;
  }
  const { user, getByRole, queryByRole } = await show(<Page />);
  await user.click(getByRole("button", { name: /#336699/ }));
  await user.click(getByRole("button", { name: "Cream" }));
  expect(heard).toHaveBeenLastCalledWith("theme:cream");
  expect(queryByRole("button", { name: "None" })).toBeNull();
  await user.click(getByRole("button", { name: /Cream/ }));
  await user.click(getByRole("button", { name: /None/ }));
  expect(heard).toHaveBeenLastCalledWith(null);
});
