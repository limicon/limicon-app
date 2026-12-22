/** The fields worth logging that drivers and SDKs add to their errors, such as postgres.js's `code`. */
const loggedFields = ["code", "errno", "status", "severity", "hint", "address", "port"] as const;

/**
 * An error as one plain object, causes included, for `console.error`. Workers Logs keeps it as a
 * single searchable event, and postgres.js puts why a connection closed on `cause`, which logging
 * the error alone drops. Picks named fields only, so a query's text and parameters, and Postgres's
 * `detail`, which quotes the row's values, stay out of the logs: they may hold members' data.
 */
export function describeError(error: unknown, depth = 0): unknown {
  if (!(error instanceof Error)) return error;
  const fields = error as Error & Record<string, unknown>;
  const described: Record<string, unknown> = { name: error.name, message: error.message };
  for (const key of loggedFields) {
    if (fields[key] !== undefined) described[key] = fields[key];
  }
  described.stack = error.stack;
  if (error.cause !== undefined && depth < 3) described.cause = describeError(error.cause, depth + 1);
  return described;
}
