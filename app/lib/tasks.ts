/**
 * The console's Tasks list (docs/feature-admin-console.md → Tasks): checking what people type, and
 * how a due date reads. Shared by the pages, the server and their tests.
 */

import { addDays } from "./calendar";
import { ADMIN_TEAMS, type AdminTeam, readTeams } from "./admin-roles";
import { CONTACT_SUBJECTS } from "./contact";

export const TASK_TITLE_MAX = 200;
export const TASK_COMMENT_MAX = 4000;

type FormLike = { has(name: string): boolean; get(name: string): unknown; getAll(name: string): unknown[] };

const text = (form: FormLike, name: string) => {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
};

/** The ids posted under `name` that are among `allowed`, each once. */
export function chosenPeople(form: FormLike, name: string, allowed: ReadonlySet<string>): string[] {
  const ids = form.getAll(name).filter((v): v is string => typeof v === "string" && allowed.has(v));
  return [...new Set(ids)];
}

/** A YYYY-MM-DD date that exists, or null for an empty box; "bad" for anything else. */
export function parseDueDate(value: string): string | null | "bad" {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return "bad";
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return "bad";
  return value;
}

/** The subject posted as `topic`: null for none, and undefined when the form didn't offer one it knows. */
function readSubject(form: FormLike): string | null | undefined {
  if (!form.has("topic")) return undefined;
  const topic = text(form, "topic");
  return topic ? CONTACT_SUBJECTS.find((s) => s.value === topic)?.value : null;
}

/** `teams` and `topic`, the task's subject, are missing when the form didn't offer them. */
export type TaskInput = { title: string; people: string[]; teams?: AdminTeam[]; topic?: string | null; dueOn: string | null };
export type TaskErrors = { title?: string; dueOn?: string };

/**
 * A new or changed task from its form: a name, the people responsible (`person`, only those in
 * `allowed`), any teams, and an optional subject and due date. Nobody chosen makes it the viewer's own task.
 */
export function checkTaskForm(form: FormLike, allowed: ReadonlySet<string>, viewer: string):
  | { ok: true; task: TaskInput }
  | { ok: false; errors: TaskErrors } {
  const title = text(form, "title");
  const due = parseDueDate(text(form, "dueOn"));
  const errors: TaskErrors = {};
  if (!title) errors.title = "Give the task a name.";
  else if ([...title].length > TASK_TITLE_MAX) errors.title = `Keep the name to ${TASK_TITLE_MAX} characters.`;
  if (due === "bad") errors.dueOn = "Choose a date from the calendar, or leave it empty.";
  if (errors.title || errors.dueOn) return { ok: false, errors };
  const people = chosenPeople(form, "person", allowed);
  const teams = readTeams(form);
  return { ok: true, task: { title, people: people.length || teams?.length ? people : [viewer], teams, topic: readSubject(form), dueOn: due as string | null } };
}

/** A comment's words, or an error. Empty is allowed only when `optional`, as on completing. */
export function checkComment(body: string, optional = false): { ok: true; body: string } | { ok: false; error: string } {
  const trimmed = body.trim();
  if (!trimmed && !optional) return { ok: false, error: "Write a comment first." };
  if ([...trimmed].length > TASK_COMMENT_MAX) return { ok: false, error: `Keep comments to ${TASK_COMMENT_MAX} characters.` };
  return { ok: true, body: trimmed };
}

/** How a due date stands against `today` (both YYYY-MM-DD): past, today, or still to come. */
export function dueState(dueOn: string | null, today: string): "overdue" | "today" | "later" | null {
  if (!dueOn) return null;
  if (dueOn < today) return "overdue";
  return dueOn === today ? "today" : "later";
}

/** Whether a task is past its due date, or due within a day: today or tomorrow, since due dates have no time. */
export function dueUrgency(dueOn: string | null, today: string): "overdue" | "soon" | null {
  if (!dueOn) return null;
  if (dueOn < today) return "overdue";
  return dueOn <= addDays(today, 1) ? "soon" : null;
}

/** Today's date where the viewer is, as YYYY-MM-DD. */
export function todayIn(zone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** A YYYY-MM-DD date as "Dec 16, 2026", the same everywhere. */
export function formatDay(day: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", dateStyle: "medium" }).format(new Date(`${day}T00:00:00Z`));
}

export type Threaded<C> = C & { replies: C[] };

/** Comments, oldest first, as threads: each one that isn't a reply, with the replies to it. */
export function threadsOf<C extends { id: string; parentId: string | null }>(comments: readonly C[]): Threaded<C>[] {
  return comments.filter((c) => !c.parentId).map((c) => ({ ...c, replies: comments.filter((r) => r.parentId === c.id) }));
}

type Named = { id: string; name: string };

/**
 * Who a task belongs to, as the Tasks pages show it: the teams given it, then the people named.
 * Naming every one of a team's people, two or more, counts as giving it to that team, since
 * whoever did so may not have known a team can be chosen. `everyone` is each person with a role
 * and the teams they're on now.
 */
export function taskOwners<P extends Named>(
  task: { people: readonly P[]; teams: readonly string[] },
  everyone: readonly { id: string; teams: readonly string[] }[],
): { teams: AdminTeam[]; people: P[] } {
  const named = new Set(task.people.map((p) => p.id));
  const covered = new Set<string>();
  const teams = ADMIN_TEAMS.map((t) => t.key).filter((team) => {
    if (task.teams.includes(team)) return true;
    const members = everyone.filter((p) => p.teams.includes(team)).map((p) => p.id);
    if (members.length < 2 || !members.every((id) => named.has(id))) return false;
    for (const id of members) covered.add(id);
    return true;
  });
  return { teams, people: task.people.filter((p) => !covered.has(p.id)) };
}

/** Open tasks split for the Tasks page: those given to people by name, and those a team has. */
export function splitByOwner<T extends { people: readonly Named[]; teams: readonly string[] }>(
  tasks: readonly T[],
  everyone: readonly { id: string; teams: readonly string[] }[],
): { individual: T[]; team: T[] } {
  const individual: T[] = [];
  const team: T[] = [];
  for (const task of tasks) (taskOwners(task, everyone).teams.length ? team : individual).push(task);
  return { individual, team };
}

/** What someone's roles let them do with tasks, from their privileges. */
export function taskAccess(privileges: ReadonlySet<string>): { isAdmin: boolean; canInbox: boolean } {
  const isAdmin = privileges.has("admin");
  return { isAdmin, canInbox: isAdmin || privileges.has("inbox") };
}
