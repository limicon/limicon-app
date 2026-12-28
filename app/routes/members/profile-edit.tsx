import { data, redirect } from "react-router";

import { ProfileForm } from "~/components/profile-form";
import { servicesContext } from "~/context";
import { refusedFields } from "~/lib/analytics";
import { missingAnswers, parseProfileForm, type ProfileErrors } from "~/lib/profile-form";
import { getProfileForEdit, saveProfile } from "~/lib/profiles.server";
import { wordingOf } from "~/lib/registration-wording";
import { getRegistrationSetup } from "~/lib/registration-wording.server";
import { ARRIVED } from "~/lib/tunnel";
import { finishProfileStep, getWelcome, isReturning } from "~/lib/welcome.server";
import type { Route } from "./+types/profile-edit";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Edit your profile · Members · Limicon" }];
}

export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const userId = services.viewer!.userId;
  const { edition } = await services.membership();
  const [profile, welcome] = await Promise.all([
    getProfileForEdit(db, userId),
    edition ? getWelcome(db, userId, edition.id) : null,
  ]);
  if (!profile) throw data("Profile not found", { status: 404 });
  // This is registration's last step until it's saved or, for someone returning, skipped.
  if (!edition || welcome?.step !== "profile") return { profile, email: services.viewer!.email, userId, setup: null, wording: null };
  const [{ wording, required }, returning] = await Promise.all([getRegistrationSetup(db), isReturning(db, userId, edition.id, profile)]);
  const canSkip = returning && Object.keys(missingAnswers(profile, required)).length === 0;
  return { profile, email: services.viewer!.email, userId, setup: { returning, canSkip, required }, wording: wordingOf(wording, "contact", "profile") };
}

/** Saves the signed-in member's own profile, and only theirs. */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const form = await request.formData();
  const userId = services.viewer!.userId;
  const db = services.db();
  const { edition } = await services.membership();
  const settingUp = edition && (await getWelcome(db, userId, edition.id))?.step === "profile" ? edition : null;
  const current = await getProfileForEdit(db, userId);
  // Required only while registering: later, members keep as much or as little on their profile as they like.
  const required = settingUp ? (await getRegistrationSetup(db)).required : [];
  if (form.get("intent") === "skip") {
    if (settingUp && current && !Object.keys(missingAnswers(current, required)).length && (await isReturning(db, userId, settingUp.id, current))) {
      await finishProfileStep(db, userId, settingUp.id);
      throw redirect(ARRIVED);
    }
    throw redirect("/members");
  }
  const { edit, errors: mistakes } = parseProfileForm(form);
  const errors = { ...missingAnswers(edit, required), ...mistakes };
  if (Object.keys(errors).length) {
    services.track("form_rejected", { form: "profile", fields: refusedFields(errors) });
    return data({ errors }, { status: 400 });
  }
  const before = current?.musicKey ?? null;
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
  if (settingUp) {
    await finishProfileStep(db, userId, settingUp.id);
    throw redirect(ARRIVED);
  }
  throw redirect(`/members/people/${userId}`);
}

export default function ProfileEdit({ loaderData, actionData }: Route.ComponentProps) {
  return <ProfileForm {...loaderData} errors={actionData?.errors} />;
}
