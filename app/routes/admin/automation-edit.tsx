import { data, Link, redirect } from "react-router";

import { AutomationForm } from "~/components/automation-form";
import { EmailTabs } from "~/components/email-tabs";
import { servicesContext } from "~/context";
import { checkAutomationForm, type AutomationErrors } from "~/lib/automation-form";
import { automationsPath, findAutomation } from "~/lib/automations";
import { getAutomationText, resetAutomationText, saveAutomationText } from "~/lib/automations.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/automation-edit";

export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("admin", "email")];

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.automation.name ?? "Automation"} · Automations · Admin · Limicon` }];
}

export async function loader({ context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const automation = findAutomation(params.key);
  if (!automation) throw data("Not found", { status: 404 });
  const [text, privileges] = await Promise.all([getAutomationText(services.db(), automation), services.privileges()]);
  return { automation, text, privileges: [...privileges], origin: services.settings.appUrl };
}

type ActionData = { errors: AutomationErrors };

/** Saves the wording, or puts back the original. */
export async function action({ context, params, request }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const automation = findAutomation(params.key);
  if (!automation) throw data("Not found", { status: 404 });
  const form = await request.formData();
  const intent = form.get("intent");
  // "reset" is what a tab opened before a deploy posts; read as a save, it would keep what it meant to undo.
  if (intent === "reset-wording" || intent === "reset") {
    await resetAutomationText(services.db(), automation.key);
    throw redirect(`/admin/automations?reset=${automation.key}`);
  }
  const result = checkAutomationForm(form, automation);
  if (!result.ok) return data<ActionData>({ errors: result.errors }, { status: 400 });
  await saveAutomationText(services.db(), automation.key, { ...result.values, userId: services.viewer!.userId });
  throw redirect(`/admin/automations?saved=${automation.key}`);
}

/** One automated email's subject and exact wording. The ticket emails can be edited under Limicon Events → Tickets too. */
export default function AutomationEdit({ loaderData, actionData }: Route.ComponentProps) {
  const { automation, text, origin, privileges } = loaderData;
  return (
    <>
      <EmailTabs privileges={privileges} />
      <p className="mb-2">
        <Link to={automationsPath(automation.category)} className="underline">← Automations</Link>
      </p>
      <h2 className="text-2xl font-semibold">{automation.name}</h2>
      <p className="mt-1 max-w-[68ch]">{automation.when}</p>
      {automation.category === "Tickets" && privileges.includes("settings") && (
        <p className="mt-2 max-w-[68ch] text-sm">
          This email is also under <Link to="/admin/limicon/tickets#emails" className="underline">Limicon Events → Tickets</Link>: a change in either place shows in both.
        </p>
      )}
      {!automation.sending && (
        <p className="mt-2 max-w-[68ch] text-sm opacity-80">
          The app doesn't send this one yet. Its wording saved here is what it will use once its sending is built.
        </p>
      )}
      <div className="mt-6">
        <AutomationForm automation={automation} text={text} origin={origin} errors={actionData?.errors ?? {}} cancelTo={automationsPath(automation.category)} />
      </div>
    </>
  );
}
