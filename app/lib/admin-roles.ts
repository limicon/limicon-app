/**
 * Admin roles (AUTH-5). Admins hold the built-in Admin role, which can do everything. Other roles
 * give a person particular privileges, such as a Bookkeeper seeing orders and money. A person may
 * hold several roles, and their privileges add up.
 */

/** The privileges a role can be given, shown as checkboxes when adding or editing a role. */
export const PRIVILEGES = [
  { key: "orders", label: "See orders and money", help: "Orders, revenue, recent buyers and incomplete purchases, and downloading orders." },
  { key: "insights", label: "See insights", help: "The Insights pages: which features people use and where they stop when registering, hosting and attending, as counts of people, never who." },
  { key: "settings", label: "Edit Limicon's settings", help: "The event's details, the registration form and the members' forms, comp tickets, ticket tiers, switches and member links." },
  { key: "inbox", label: "View and reply to team@limicon.org emails", help: "Emails → Inbox: reading, replying to, forwarding and assigning the team's email, and its settings." },
  { key: "email", label: "Send emails from team@limicon.org", help: "The Mailing list page, and Emails → Campaigns and Automations: sending emails to groups of people and editing the automated emails' wording." },
  { key: "website", label: "Edit website", help: "Website pages on the site and in the console, the registration pages' wording, the FAQ and the policies, and uploading images and files." },
  { key: "updates", label: "Post announcements to the website", help: "Posts on the Members area's Announcements page, such as the newsletter: adding and editing their own posts and templates but not deleting any, and seeing when members edit comments." },
] as const;

/**
 * `admin` belongs only to the Admin role: the people, sessions, roles and team pages. `organizing`
 * belongs to no role: admins on the Organizing Team have it, for Discussions.
 */
export type Privilege = (typeof PRIVILEGES)[number]["key"] | "admin" | "organizing";
/** Everything the Admin role gives. */
export const ALL_PRIVILEGES: Privilege[] = ["admin", ...PRIVILEGES.map((p) => p.key)];

export function isPrivilege(value: unknown): value is Privilege {
  return ALL_PRIVILEGES.includes(value as Privilege);
}

/** The built-in Admin role, which has every privilege, including ones added later. */
export const ADMIN_ROLE = "full";

/** The teams an admin can be on. Each has an inbox group that emails whoever is on it. */
export const ADMIN_TEAMS = [
  { key: "organizing", name: "Organizing Team" },
  { key: "tech", name: "Tech Team" },
] as const;
export type AdminTeam = (typeof ADMIN_TEAMS)[number]["key"];

/** Why someone else can't change who's on the Organizing Team: they could let themselves into its Discussions. */
export const ORGANIZING_ONLY = "Only someone on the Organizing Team can change who's on it.";

/**
 * The teams ticked in a form, or undefined when the form didn't show them: an unticked box
 * posts nothing, so the form says it has them with a hidden `teams` field.
 */
export function readTeams(form: { has(name: string): boolean; getAll(name: string): unknown[] }): AdminTeam[] | undefined {
  if (!form.has("teams")) return undefined;
  const ticked = form.getAll("team");
  return ADMIN_TEAMS.map((t) => t.key).filter((key) => ticked.includes(key));
}

export type Role = { key: string; name: string; privileges: Privilege[]; builtIn: boolean; holders: number };

export const ROLE_NAME_MAX = 60;

/** A role's name and ticked privileges, from its form. Only the Admin role has `admin`. */
export function checkRoleForm(form: { get(name: string): unknown; getAll(name: string): unknown[] }):
  | { ok: true; name: string; privileges: Privilege[] }
  | { ok: false; input: { name: string; privileges: string[] }; errors: { name?: string; privileges?: string } } {
  const name = typeof form.get("name") === "string" ? (form.get("name") as string).trim() : "";
  const ticked = form.getAll("privilege").filter((p): p is string => typeof p === "string");
  const privileges = PRIVILEGES.map((p) => p.key).filter((p) => ticked.includes(p));
  const errors: { name?: string; privileges?: string } = {};
  if (!name) errors.name = "Give the role a name.";
  else if ([...name].length > ROLE_NAME_MAX) errors.name = `Keep the name to ${ROLE_NAME_MAX} characters.`;
  else if (name.toLowerCase() === "admin") errors.name = "Admin is the built-in role. Choose another name.";
  if (!privileges.length) errors.privileges = "Tick at least one thing this role can do.";
  if (errors.name || errors.privileges) return { ok: false, input: { name, privileges: ticked }, errors };
  return { ok: true, name, privileges };
}

/** A key for a new role from its name, such as "Site editor" → `site_editor`, unique among `taken`. */
export function roleKeyFromName(name: string, taken: Set<string>) {
  const base =
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .replace(/^(\d)/, "r_$1")
      .slice(0, 30) || "role";
  let key = base;
  for (let n = 2; taken.has(key); n++) key = `${base}_${n}`;
  return key;
}

/** The longest reason an admin can give for removing someone from a role. */
export const REMOVAL_REASON_MAX = 300;

/**
 * Checks a change to a person's roles by an admin. Admins may give anyone the Admin role but may
 * take it away only from themselves, and only while another admin remains. Taking any role away
 * needs a short reason, which is kept as a record; adding roles needs none.
 */
export function checkRoleChange(args: {
  current: string[];
  next: string[];
  isSelf: boolean;
  otherAdmins: number;
  reason?: string;
}): { ok: true } | { ok: false; problem: string } {
  const losingAdmin = args.current.includes(ADMIN_ROLE) && !args.next.includes(ADMIN_ROLE);
  if (losingAdmin && !args.isSelf) return { ok: false, problem: "Admins can't remove admin status from someone else." };
  if (losingAdmin && args.otherAdmins === 0) return { ok: false, problem: "You're the only admin, so you can't step down until someone else is one." };
  if (args.current.some((k) => !args.next.includes(k))) {
    const reason = args.reason?.trim() ?? "";
    if (!reason) return { ok: false, problem: "Say why you're removing the role." };
    if ([...reason].length > REMOVAL_REASON_MAX) return { ok: false, problem: `Keep the reason to ${REMOVAL_REASON_MAX} characters.` };
  }
  return { ok: true };
}
