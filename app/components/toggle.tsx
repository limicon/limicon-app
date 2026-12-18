import type { ComponentProps } from "react";

/** An on/off switch: a checkbox that looks and reads as one. Its label is the caller's. */
export function Toggle(props: Omit<ComponentProps<"input">, "type" | "role" | "className">) {
  return (
    <span className="relative mt-0.5 inline-flex h-6 w-11 shrink-0">
      <input {...props} type="checkbox" role="switch"
        className="peer size-full cursor-pointer appearance-none rounded-full border border-brand-9db5b9 bg-brand-c9dadc transition-colors checked:border-brand-15383f checked:bg-brand-15383f disabled:cursor-default disabled:opacity-50 dark:border-brand-3a5359 dark:bg-brand-24363b dark:checked:border-brand-8cc7d3 dark:checked:bg-brand-8cc7d3" />
      <span aria-hidden="true"
        className="pointer-events-none absolute top-1 left-1 size-4 rounded-full bg-[#fdf3e8] shadow transition-transform peer-checked:translate-x-5 dark:bg-brand-0f1c1e" />
    </span>
  );
}
