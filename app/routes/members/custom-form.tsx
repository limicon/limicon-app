import { useEffect, useRef } from "react";
import { data, Form, Link, redirect, useNavigation } from "react-router";

import { card, primaryButton } from "~/components/admin-ui";
import { CustomFormFields } from "~/components/custom-form-fields";
import { servicesContext } from "~/context";
import { customFormPath } from "~/lib/custom-forms";
import { addCustomFormResponse, getCustomForm } from "~/lib/custom-forms.server";
import { CUSTOM, readAddedAnswers, type AddedAnswer } from "~/lib/form-builder";
import { formClosedPath } from "~/lib/form-wording";
import type { Route } from "./+types/custom-form";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.title ?? "Form"} · Members · Limicon` }];
}

/** The form, or a redirect to Home saying it isn't open while admins have it hidden. */
async function findForm(context: Route.LoaderArgs["context"], slug: string) {
  const form = await getCustomForm(context.get(servicesContext).db(), slug);
  if (!form) throw data("Not found", { status: 404 });
  if (!form.shown) throw redirect(formClosedPath(form.slug));
  return form;
}

export async function loader({ context, params, request }: Route.LoaderArgs) {
  const { title, intro, additions } = await findForm(context, params.slug);
  return { title, intro, additions, sent: new URL(request.url).searchParams.has("sent") };
}

/** Sends the signed-in member's answers to the admins. */
export async function action({ context, params, request }: Route.ActionArgs) {
  const form = await findForm(context, params.slug);
  const services = context.get(servicesContext);
  const posted = await request.formData();
  const { answers, errors } = readAddedAnswers(CUSTOM, form.additions, posted);
  if (Object.keys(errors).length) return { errors, answers };
  await addCustomFormResponse(services.db(), form.id, services.viewer!.userId, answers);
  throw redirect(`${customFormPath(form.slug)}?sent=1`);
}

/** A form admins made with Add New Form, as members fill it in. */
export default function CustomFormPage({ loaderData, actionData }: Route.ComponentProps) {
  const { title, intro, additions, sent } = loaderData;
  const busy = useNavigation().state !== "idle";
  return (
    <div>
      <p className="text-sm"><Link to="/members" className="underline">← Home</Link></p>
      <h1 className="mt-2 text-3xl font-semibold">{title}</h1>
      {sent ? (
        <Sent />
      ) : (
        // A new key after a failed send puts back what was answered, with the problems marked.
        <Form method="post" noValidate className="mt-6 grid max-w-3xl gap-6" key={actionData ? "retry" : "first"}>
          {actionData && (
            <p role="alert" className="rounded-lg border border-[#B3261E] p-3 font-medium text-[#B3261E] dark:text-[#F2B8B5]">
              The form isn't sent yet. Answer the questions marked below.
            </p>
          )}
          <CustomFormFields intro={intro} additions={additions} saved={actionData?.answers as AddedAnswer[] | undefined} errors={actionData?.errors} />
          <div>
            <button type="submit" disabled={busy} className={primaryButton}>{busy ? "Sending…" : "Submit"}</button>
          </div>
        </Form>
      )}
    </div>
  );
}

function Sent() {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <section className={`${card} mt-6 grid gap-3`}>
      <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold outline-none">Thank you. Your answers were sent.</h2>
      <p>Limicon's admins can now read them.</p>
      <p><Link to="/members" className="underline">Back to Home</Link></p>
    </section>
  );
}
