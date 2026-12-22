import { describe, expect, test } from "vitest";

import { describeError } from "./log-error";

describe("describeError", () => {
  test("keeps the message, the driver's code and the cause", () => {
    const cause = Object.assign(new Error("max clients reached in session mode"), { code: "XX000" });
    const error = Object.assign(new Error("write CONNECTION_CLOSED db.local:5432", { cause }), {
      code: "CONNECTION_CLOSED",
    });
    expect(describeError(error)).toMatchObject({
      name: "Error",
      message: "write CONNECTION_CLOSED db.local:5432",
      code: "CONNECTION_CLOSED",
      cause: { message: "max clients reached in session mode", code: "XX000" },
    });
  });

  test("leaves out a query's text and parameters, and the row's values", () => {
    const error = Object.assign(new Error("duplicate key"), {
      query: "insert into profiles (email) values ($1)",
      parameters: ["member@example.org"],
      detail: "Key (email)=(member@example.org) already exists.",
    });
    const logged = JSON.stringify(describeError(error));
    expect(logged).not.toContain("insert into profiles");
    expect(logged).not.toContain("member@example.org");
  });

  test("stops following causes after three levels", () => {
    let error: Error = new Error("root");
    for (let i = 0; i < 5; i++) error = new Error(`level ${i}`, { cause: error });
    const described = describeError(error) as { cause: { cause: { cause: { cause?: unknown } } } };
    expect(described.cause.cause.cause).toMatchObject({ message: "level 1" });
    expect(described.cause.cause.cause.cause).toBeUndefined();
  });

  test("passes other thrown values through", () => {
    expect(describeError("not an error")).toBe("not an error");
    expect(describeError(undefined)).toBeUndefined();
  });
});
