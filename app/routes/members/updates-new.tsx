import { data, Link, redirect } from "react-router";

import { UpdatePostForm } from "~/components/update-post-form";
import { servicesContext } from "~/context";
import { isUuid } from "~/lib/uuid";
import { checkPostForm } from "~/lib/updates";
import { queueUpdatePostEmails } from "~/lib/email-outbox.server";
import { queueUpdatePostPhones } from "~/lib/phone-alerts.server";
import { createPost, listTemplates } from "~/lib/updates.server";
import type { Route } from "./+types/updates-new";

export function meta({}: Route.MetaArgs) {
  return [{ title: "New post · Announcements · Limicon" }];
}

/** Only people whose role has the `updates` privilege post. */
async function requirePoster(context: Route.LoaderArgs["context"]) {
  const services = context.get(servicesContext);
  if (!(await services.privileges()).has("updates")) throw data("Your role can't post updates.", { status: 403 });
  return services;
}

export async function loader({ context }: Route.LoaderArgs) {
  const services = await requirePoster(context);
  const isAdmin = (await services.privileges()).has("admin");
  // updates-templates.ts checks who may save, update and delete them.
  return { templates: await listTemplates(services.db(), { userId: services.viewer!.userId, isAdmin }), isAdmin };
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = await requirePoster(context);
  const form = await request.formData();
  const checked = checkPostForm(form);
  if (!checked.ok) return data(checked, { status: 400 });
  const chosen = form.get("template");
  const template = isUuid(chosen) ? chosen : null;
  const db = services.db();
  const authorId = services.viewer!.userId;
  const postId = await createPost(db, { authorId, title: checked.title, body: checked.body, template });
  const email = form.get("email");
  const about = { postId, editionId: (await services.membership()).edition?.id ?? null, authorId };
  if (email === "chose" || email === "all") await queueUpdatePostEmails(db, { ...about, everyone: email === "all" });
  await queueUpdatePostPhones(db, about);
  throw redirect("/members/updates");
}

export default function NewUpdate({ loaderData, actionData }: Route.ComponentProps) {
  return (
    <section>
      <p>
        <Link to="/members/updates" className="underline">Back to Announcements</Link>
      </p>
      <h1 className="mt-4 text-3xl font-semibold">New post</h1>
      <p className="mt-2 mb-6 max-w-[68ch]">Write a post from scratch, or start from a template. Every member sees it in Announcements once you post it.</p>
      <UpdatePostForm initial={{ title: "", body: null }} errors={actionData?.errors} submitLabel="Post" offerEmail
        templates={loaderData.templates} canDeleteTemplates={loaderData.isAdmin} />
    </section>
  );
}
