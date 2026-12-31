import { expect, test } from "vitest";

import { networkOf } from "./attempt-limits";

test("a network is an IPv4 address or an IPv6 /64, and a developer's computer has none", () => {
  expect(networkOf("203.0.113.7")).toBe("203.0.113.7");
  expect(networkOf("::ffff:203.0.113.7")).toBe("203.0.113.7");
  const home = networkOf("2001:db8:1:2:aaaa:bbbb:cccc:dddd");
  expect(home).toBe("2001:db8:1:2::/64");
  for (const same of ["2001:db8:1:2::1", "2001:0DB8:0001:0002::9", "2001:db8:1:2:0:0:0:1"]) expect(networkOf(same), same).toBe(home);
  expect(networkOf("2001:db8::1")).toBe("2001:db8:0:0::/64");
  expect(networkOf("2001:db8:1:3::1")).not.toBe(home);
  for (const none of [null, "", "127.0.0.1", "::1", "::ffff:127.0.0.1"]) expect(networkOf(none)).toBeNull();
});
