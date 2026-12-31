import { data, Link } from "react-router";

import { primaryButton } from "~/components/admin-ui";
import { CustomFormFields } from "~/components/custom-form-fields";
import { ShareFormButton } from "~/components/share-form-button";
import { servicesContext } from "~/context";
import { customFormAdminPath, customFormPath } from "~/lib/custom-forms";
import { getCustomForm } from "~/lib/custom-forms.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/custom-form-preview";

/** Needs the `settings` privilege (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("settings")];

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.title ?? "Form"} · Admin · Limicon` }];
}

export async function loader({ context, params }: Route.LoaderArgs) {
  const form = await getCustomForm(context.get(servicesContext).db(), params.slug);
  if (!form) throw data("Not found", { status: 404 });
  return { slug: form.slug, title: form.title, intro: form.intro, additions: form.additions };
}

/** A form made from scratch as members see it. Admins can try any answer, but nothing is sent. */
export default function AdminCustomFormPreview({ loaderData }: Route.ComponentProps) {
  const { slug, title, intro, additions } = loaderData;
  return (
    <>
      <p>
        <Link to="/admin/forms" className="underline">Back to Forms</Link>
      </p>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="min-w-0 text-3xl font-semibold wrap-anywhere">{title}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Link to={customFormAdminPath(slug)} className={primaryButton}>Edit</Link>
          <ShareFormButton title={title} path={customFormPath(slug)} />
        </div>
      </div>
      <p className="mt-3 max-w-[68ch] rounded-lg bg-brand-e3eef0 px-4 py-3 text-sm font-medium dark:bg-brand-24363b">
        A preview of what members see. Try any answer: nothing is sent or saved.
      </p>
      <form className="mt-6 grid max-w-3xl gap-6" noValidate onSubmit={(event) => event.preventDefault()}>
        <CustomFormFields intro={intro} additions={additions} />
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled className={`${primaryButton} opacity-60`}>Submit</button>
          <span className="text-sm">This is a preview, so nothing here is sent.</span>
        </div>
      </form>
    </>
  );
}
