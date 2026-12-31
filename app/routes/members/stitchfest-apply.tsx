import { data, Form, Link, redirect, useNavigation } from "react-router";

import { primaryButton } from "~/components/admin-ui";
import { StitchFields } from "~/components/stitch-ui";
import { servicesContext } from "~/context";
import { readAddedAnswers } from "~/lib/form-builder";
import { missingAnswers } from "~/lib/form-required";
import { getShownForm } from "~/lib/form-wording.server";
import { getOwnProfile } from "~/lib/profiles.server";
import { checkApplication, STITCHFEST_PATH } from "~/lib/stitchfest";
import { addStitchApplication } from "~/lib/stitchfest.server";
import type { Route } from "./+types/stitchfest-apply";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Stitchfest Application · Members · Limicon" }];
}

export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const [{ edition }, { wording, additions }, profile] = await Promise.all([
    services.membership(),
    getShownForm(db, "stitchfest"),
    getOwnProfile(db, services.viewer!.userId),
  ]);
  // Without a current Limicon there's no Stitchfest to apply to.
  if (!edition) throw redirect(STITCHFEST_PATH);
  return { wording, additions, name: [profile?.firstName, profile?.lastName].filter(Boolean).join(" ") || "Not on your profile yet", email: services.viewer!.email ?? null };
}

/** Sends the signed-in member's application, which waits for an admin to approve it. */
export async function action({ context, request }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const [{ edition }, { additions }] = await Promise.all([services.membership(), getShownForm(db, "stitchfest")]);
  if (!edition) throw redirect(STITCHFEST_PATH);
  const form = await request.formData();
  const { input, errors, value } = checkApplication(form, additions.hidden);
  const added = readAddedAnswers("stitchfest", additions, form);
  const all = { ...missingAnswers("stitchfest", additions, { photo: Boolean(input.photo), link: Boolean(input.link) }), ...errors, ...added.errors };
  if (Object.keys(all).length) return data({ input, added: added.answers, errors: all }, { status: 400 });
  await addStitchApplication(db, edition.id, services.viewer!.userId, value, added.answers);
  throw redirect(`${STITCHFEST_PATH}?sent=1`);
}

export default function StitchfestApply({ loaderData, actionData }: Route.ComponentProps) {
  const busy = useNavigation().state !== "idle";
  return (
    <div>
      <p className="text-sm"><Link to={STITCHFEST_PATH} className="underline">← Stitchfest</Link></p>
      <h1 className="mt-2 text-3xl font-semibold">Stitchfest Application</h1>
      {/* A new key after a failed send puts back what was answered, with the problems marked. */}
      <Form method="post" noValidate className="mt-6 grid max-w-3xl gap-6" key={actionData ? "retry" : "first"}>
        {actionData && (
          <p role="alert" className="rounded-lg border border-[#B3261E] p-3 font-medium text-[#B3261E] dark:text-[#F2B8B5]">
            Your application isn't sent yet. Fix what's marked below.
          </p>
        )}
        <StitchFields {...loaderData} input={actionData?.input} added={actionData?.added} errors={actionData?.errors} />
        <div>
          <button type="submit" disabled={busy} className={primaryButton}>{busy ? "Sending…" : "Submit"}</button>
        </div>
      </Form>
    </div>
  );
}
