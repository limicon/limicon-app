import { data, Form, redirect, useNavigation } from "react-router";

import { card, Notice, primaryButton } from "~/components/admin-ui";
import { ConfirmButton } from "~/components/confirm-button";
import { readSwitchesForm } from "~/lib/admin-forms";
import { getEditionSettings, updateEditionSettings } from "~/lib/admin.server";
import { editionFor } from "~/lib/current-edition.server";
import { makeEventLive } from "~/lib/limicon-events.server";
import type { Route } from "./+types/limicon-settings";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Settings · Limicon · Admin · Limicon" }];
}

export async function loader({ context, params, request }: Route.LoaderArgs) {
  const { services, edition } = await editionFor(context, params.year);
  return {
    live: edition.live,
    name: edition.name,
    settings: await getEditionSettings(services.db(), edition.id),
    saved: new URL(request.url).searchParams.get("saved"),
  };
}

const PROBLEMS = {
  running: "The current event hasn't ended. Switching now would close the Members area to everyone with a ticket to it, so this can be made live once it's over.",
  earlier: "A later year's event is already live, so this one can't become the current event.",
};

export async function action({ request, context, params }: Route.ActionArgs) {
  const { services, edition, path } = await editionFor(context, params.year);
  const form = await request.formData();
  if (form.get("intent") === "make-live") {
    const outcome = await makeEventLive(services.db(), edition.id);
    if (outcome !== "live") return data({ problem: PROBLEMS[outcome] }, { status: 409 });
    throw redirect(`${path}/settings?saved=live`);
  }
  if (form.get("intent") !== "settings") throw data("Unknown action", { status: 400 });
  await updateEditionSettings(services.db(), edition.id, readSwitchesForm(form));
  throw redirect(`${path}/settings?saved=settings`);
}

/** Limicon Events → Settings: the edition's switches (REG-10, CAL-9, CON-3). */
export default function LimiconSettings({ loaderData, actionData }: Route.ComponentProps) {
  const { settings, saved, live, name } = loaderData;
  const busy = useNavigation().state !== "idle";
  return (
    <>
      {saved && !actionData && <Notice>{saved === "live" ? `${name} is live: the website, registration and the Members area use it now.` : "Switches saved."}</Notice>}
      {actionData?.problem && <Notice tone="problem">{actionData.problem}</Notice>}
      {!live && (
        <Form method="post" className={`${card} mb-4 grid gap-3`}>
          <input type="hidden" name="intent" value="make-live" />
          <h2 className="text-lg font-semibold">Make this event live</h2>
          <p className="max-w-[68ch]">
            Switches the website, registration and the Members area from the current event to {name}. You can do this once the
            current event has ended. From then on, the Members area needs a ticket to {name}.
          </p>
          <div>
            <ConfirmButton disabled={busy} message={`Make ${name} live? The website, registration and the Members area switch to it now, and only people with a ticket to it can open the Members area. This can't be undone here.`} className={primaryButton}>
              Make live
            </ConfirmButton>
          </div>
        </Form>
      )}
      <Form method="post" className={`${card} grid gap-4`} key={JSON.stringify(settings)}>
        <input type="hidden" name="intent" value="settings" />
        <h2 className="text-lg font-semibold">Switches</h2>
        <Switch
          name="registrationOpen"
          label="Registration is open"
          help="When it's closed, the tickets page says so instead of registering people (REG-10)."
          defaultChecked={settings.registrationOpen}
        />
        <Switch
          name="hostFormOpen"
          label="Turn Host a Session form on"
          help="When it's off, members still see the schedule, but Host a session is grayed out and they can't start a new session. It turns off by itself once Limicon's end time under Event Info passes, and members' Schedule closes then too. Admins can always host (CAL-9)."
          defaultChecked={settings.hostFormOpen}
        />
        <Switch
          name="analyticsOn"
          label="Record statistics"
          help="Records which pages and features members and visitors use, phones and computers apart, never what anyone writes or searches for. Turn it on once the Privacy Policy says so. Pages already open start counting when they're next reloaded."
          defaultChecked={settings.analyticsOn}
        />
        <div>
          <button type="submit" disabled={busy} className={primaryButton}>Save switches</button>
        </div>
      </Form>
    </>
  );
}

function Switch({ name, label, help, defaultChecked }: { name: string; label: string; help: string; defaultChecked: boolean }) {
  return (
    <label className="flex gap-3">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="mt-1 size-4" />
      <span>
        <span className="block font-medium">{label}</span>
        <span className="block text-sm opacity-80">{help}</span>
      </span>
    </label>
  );
}
