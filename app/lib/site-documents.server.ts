/**
 * Site documents admins edit without code (PUB-2): the Privacy Policy, the Code of Conduct, the
 * Host Guidelines and any policies admins add. A built-in policy nobody has edited yet has no body, and its page
 * shows the text that ships with the app; an added policy always has one. Nothing here checks
 * who is saving: callers check the `website` privilege first.
 */
import type { Db } from "~/lib/db.server";
import { cleanRichText, type RichDoc } from "~/lib/rich-text";
import { BUILT_IN_POLICIES, MEMBERS_ONLY_POLICIES, policySlug } from "~/lib/site-documents";

export type SiteDocument = {
  slug: string;
  title: string;
  body: RichDoc | null;
  updatedAt: Date;
  updatedBy: string | null;
};

/** Every policy: the built-in ones first, then the added ones by title. */
export async function listSiteDocuments(sql: Db): Promise<SiteDocument[]> {
  const rows = await sql<(Omit<SiteDocument, "body"> & { body: unknown })[]>`
    select d.slug, d.title, d.body, d.updated_at as "updatedAt",
           coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), u.email) as "updatedBy"
    from public.site_documents d
    left join public.profiles p on p.id = d.updated_by
    left join auth.users u on u.id = p.id
    order by array_position(${[...BUILT_IN_POLICIES]}::text[], d.slug), lower(d.title), d.slug
  `;
  return rows.map((row) => ({ ...row, body: cleanRichText(row.body) }));
}

/** Every public policy's address and title, in the same order, for the site map. */
export async function listPolicyLinks(sql: Db): Promise<{ slug: string; title: string }[]> {
  return sql<{ slug: string; title: string }[]>`
    select slug, title from public.site_documents
    where slug <> all(${[...MEMBERS_ONLY_POLICIES]}::text[])
    order by array_position(${[...BUILT_IN_POLICIES]}::text[], slug), lower(title), slug
  `;
}

export async function getSiteDocument(sql: Db, slug: string): Promise<SiteDocument | null> {
  return (await listSiteDocuments(sql)).find((d) => d.slug === slug) ?? null;
}

/** A built-in document's text once an admin has edited it, with the date for its foot. */
export type EditedText = { body: RichDoc; updated: string };

/** The text admins gave a built-in document, or null while its page shows the text that ships with the app. */
export async function getEditedText(sql: Db, slug: string): Promise<EditedText | null> {
  const doc = await getSiteDocument(sql, slug);
  return doc?.body ? { body: doc.body, updated: lastUpdatedLabel(doc.updatedAt) } : null;
}

/**
 * The date under a policy: the day it was last saved, in Toronto, where Limicon is run, so
 * nobody has to remember to change it by hand.
 */
export function lastUpdatedLabel(at: Date) {
  const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Toronto" }).format(at);
  return `Last updated ${day}`;
}

type RichNode = { type?: string; text?: string; content?: RichNode[] };

function plainText(node: RichNode): string {
  return node.text ?? (node.content ?? []).map(plainText).join("");
}

/**
 * The document without any top-level "Last updated …" paragraph typed into it, since the page
 * adds the real date itself.
 */
export function withoutUpdatedLine(doc: RichDoc): RichDoc {
  const root = doc as RichNode;
  const content = (root.content ?? []).filter((node) => !(node.type === "paragraph" && /^\s*last updated\b/i.test(plainText(node))));
  return { ...root, content: content.length ? content : [{ type: "paragraph" }] } as RichDoc;
}

/** Adds a policy, which its page shows straight away, and returns its slug. */
export async function addSiteDocument(sql: Db, title: string, body: RichDoc, by: string): Promise<string> {
  for (let attempt = 1; attempt <= 100; attempt++) {
    const slug = policySlug(title, attempt);
    const added = await sql`
      insert into public.site_documents (slug, title, body, updated_by)
      values (${slug}, ${title}, ${sql.json(withoutUpdatedLine(body) as never)}, ${by})
      on conflict (slug) do nothing
      returning slug
    `;
    if (added.length) return slug;
  }
  throw new Error("No free address for this policy's title");
}

export async function saveSiteDocument(sql: Db, slug: string, body: RichDoc, by: string) {
  body = withoutUpdatedLine(body);
  await sql`
    update public.site_documents set body = ${sql.json(body as never)}, updated_by = ${by}, updated_at = now()
    where slug = ${slug}
  `;
}
