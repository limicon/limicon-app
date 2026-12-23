import { data, Form, redirect, useNavigation } from "react-router";

import { card, Notice, primaryButton } from "~/components/admin-ui";
import { readSwitchesForm } from "~/lib/admin-forms";
import { getEditionSettings, updateEditionSettings } from "~/lib/admin.server";
import { currentEdition } from "~/lib/current-edition.server";
import type { Route } from "./+types/limicon-settings";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Settings · Limicon · Admin · Limicon" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const { services, edition } = await currentEdition(context);
  return {
    settings: await getEditionSettings(services.db(), edition.id),
    saved: new URL(request.url).searchParams.has("saved"),
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { services, edition } = await currentEdition(context);
  const form = await request.formData();
  if (form.get("intent") !== "settings") throw data("Unknown action", { status: 400 });
  await updateEditionSettings(services.db(), edition.id, readSwitchesForm(form));
  throw redirect("/admin/limicon/settings?saved=settings");
}

/** Limicon → Settings: the edition's switches (REG-10, CAL-9, CON-3). */
export default function LimiconSettings({ loaderData }: Route.ComponentProps) {
  const { settings, saved } = loaderData;
  const busy = useNavigation().state !== "idle";
  return (
    <>
      {saved && <Notice>Switches saved.</Notice>}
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
