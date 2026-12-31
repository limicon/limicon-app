import { Link } from "react-router";

import { CoCreationForm } from "~/components/co-creation-input";
import { servicesContext } from "~/context";
import { checkSuggestion } from "~/lib/co-creation";
import { addSuggestion } from "~/lib/co-creation.server";
import { readAddedAnswers } from "~/lib/form-builder";
import { getMemberForm } from "~/lib/form-wording.server";
import type { Route } from "./+types/co-creation";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.wording.title ?? "Co-Creation Meeting Input"} · Limicon` }];
}

export async function loader({ context }: Route.LoaderArgs) {
  const { wording, additions } = await getMemberForm(context.get(servicesContext).db(), "co-creation");
  return { wording, additions };
}

/** Saves what the signed-in member wrote, here or in the dashboard's pop-up. */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const form = await request.formData();
  const checked = checkSuggestion(form);
  const { additions } = await getMemberForm(services.db(), "co-creation");
  const added = readAddedAnswers("co-creation", additions, form);
  if (!checked.ok) return { ...checked, errors: added.errors };
  if (Object.keys(added.errors).length) return { ok: false as const, problem: "It isn't sent yet. Answer the questions marked above.", errors: added.errors };
  const { edition } = await services.membership();
  if (!edition) return { ok: false as const, problem: "There's no Limicon to send this to yet." };
  await addSuggestion(services.db(), { editionId: edition.id, userId: services.viewer!.userId, body: checked.body, added: added.answers });
  return { ok: true as const };
}

/** Co-Creation Meeting Input on a page of its own, which the link admins share opens. */
export default function CoCreation({ loaderData }: Route.ComponentProps) {
  return (
    <div className="max-w-3xl">
      <p><Link to="/members" className="underline">Back to Home</Link></p>
      <h1 className="mt-4 text-3xl font-semibold">{loaderData.wording.title}</h1>
      <CoCreationForm {...loaderData} />
    </div>
  );
}
