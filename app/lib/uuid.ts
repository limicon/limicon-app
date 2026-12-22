const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether `value` is an id Postgres will take for a uuid column; it fails the query on anything else. */
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}
