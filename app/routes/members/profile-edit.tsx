import { data, redirect } from "react-router";

import { ProfileForm } from "~/components/profile-form";
import { servicesContext } from "~/context";
import { refusedFields } from "~/lib/analytics";
import { parseProfileForm, type ProfileErrors } from "~/lib/profile-form";
import { getProfileForEdit, saveProfile } from "~/lib/profiles.server";
import type { Route } from "./+types/profile-edit";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Edit your profile · Members · Limicon" }];
}

export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const userId = services.viewer!.userId;
  const profile = await getProfileForEdit(db, userId);
  if (!profile) throw data("Profile not found", { status: 404 });
  return { profile, email: services.viewer!.email, userId };
}

/** Saves the signed-in member's own profile, and only theirs. */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const form = await request.formData();
  const userId = services.viewer!.userId;
  const db = services.db();
  const { edit, errors } = parseProfileForm(form);
  if (Object.keys(errors).length) {
    services.track("form_rejected", { form: "profile", fields: refusedFields(errors) });
    return data({ errors }, { status: 400 });
  }
  const before = (await getProfileForEdit(db, userId))?.musicKey ?? null;
  if (edit.musicKey && edit.musicKey !== before) {
    // Only a song this member uploaded may go on their profile.
    const song = await services.media.head(edit.musicKey);
    if (song?.customMetadata?.uploadedBy !== userId) {
      const errors: ProfileErrors = { musicKey: "Upload the song again." };
      services.track("form_rejected", { form: "profile", fields: ["musicKey"] });
      return data({ errors }, { status: 400 });
    }
  }
  await saveProfile(db, userId, edit);
  // Old songs aren't kept. The archive logs that the song changed, without the recording.
  if (before && before !== edit.musicKey) await services.media.delete(before);
  throw redirect(`/members/people/${userId}`);
}

export default function ProfileEdit({ loaderData, actionData }: Route.ComponentProps) {
  return <ProfileForm {...loaderData} errors={actionData?.errors} />;
}
