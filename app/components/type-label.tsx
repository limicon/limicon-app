import { typeColor, typeLabel } from "~/lib/type-colors";

/** A session type's color dot and name. The name keeps the coding readable without color (CAL-11). */
export function TypeLabel({ type }: { type: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden="true" className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: typeColor(type) }} />
      <span>{typeLabel(type)}</span>
    </span>
  );
}

/** Every type a session has, each with its dot. */
export function TypeLabels({ types }: { types: readonly string[] }) {
  return types.map((type) => <TypeLabel key={type} type={type} />);
}
