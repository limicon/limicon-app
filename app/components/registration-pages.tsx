import { Form, Link, useNavigation } from "react-router";

import { RegistrationFields } from "~/components/registration-fields";
import { SignInForm } from "~/components/sign-in-form";
import { Words } from "~/components/words";
import type { RegistrationErrors, RegistrationField, RegistrationInput } from "~/lib/registration-form";
import { fillIn, type RegistrationWording } from "~/lib/registration-wording";

/**
 * What each registration page says, inside the tunnel's glass: `/tickets` shows them to registrants,
 * and the console's registration preview to admins, so what admins review is what people get.
 * `name` is the event's, such as "Limicon 2027".
 */
type Page = { wording: RegistrationWording; name: string };

/** The first step: asking for an email, then, once the link is on its way to `sentTo`, saying so. */
export function EmailPage({ wording, name, sentTo, googleEnabled, error }: Page & { sentTo: string | null; googleEnabled: boolean; error: string | null }) {
  if (sentTo) {
    return (
      <>
        <h1>{wording["sent.title"]}</h1>
        <p role="status" className="mt-6"><Words text={wording["sent.text"]!} email={sentTo} /></p>
      </>
    );
  }
  return (
    <>
      <h1>{fillIn(wording.title!, { edition: name })}</h1>
      <p className="mt-6"><Words text={wording["email.intro"]!} /></p>
      <SignInForm googleEnabled={googleEnabled} error={error} submitLabel={wording["email.button"]!} />
    </>
  );
}

/** What `/tickets` says while registration is closed. */
export function ClosedPage({ wording, name }: Page) {
  return (
    <>
      <h1>{fillIn(wording.title!, { edition: name })}</h1>
      <p className="mt-4"><Words text={wording["closed.text"]!} /></p>
    </>
  );
}

/** One page of the registration form. `children` go after its fields. */
export function AnswersForm({
  wording,
  step,
  fields,
  input,
  errors,
  email,
  prefilled,
  comp,
  children,
}: {
  wording: RegistrationWording;
  step: "contact" | "questions";
  fields: RegistrationField[];
  input: RegistrationInput;
  errors: RegistrationErrors;
  email: string | null;
  prefilled: boolean;
  comp: boolean;
  children: React.ReactNode;
}) {
  const saving = useNavigation().state !== "idle";
  const intro = wording[step === "questions" ? (comp ? "questions.comp" : "questions.intro") : comp ? "contact.comp" : "contact.intro"];
  return (
    <Form method="post" className="mt-6 grid gap-6" noValidate>
      {Object.keys(errors).length > 0 ? (
        <p role="alert" className="rounded-lg border border-[#B3261E] p-3 font-medium text-[#B3261E] dark:text-[#F2B8B5]">
          <Words text={wording.mistakes!} />
        </p>
      ) : prefilled ? (
        <p role="status" className="rounded-lg border border-[#4C8C5A] bg-[#EAF5EC] p-3 dark:bg-[#17301C]">
          {wording["returning.hello"] && <strong>{wording["returning.hello"]} </strong>}
          <Words text={wording[comp ? "contact.compReturning" : "contact.returning"]!} />
        </p>
      ) : (
        intro && <p className="max-w-[68ch]"><Words text={intro} /></p>
      )}

      <RegistrationFields wording={wording} fields={fields} input={input} errors={errors} email={email} withName={step === "contact"} />
      {children}

      <div>
        <button
          type="submit"
          name="intent"
          value={step}
          disabled={saving}
          className="rounded-lg bg-brand-1f5f68 px-4 py-2 font-medium text-white disabled:opacity-60"
        >
          {saving ? "Saving…" : wording.continue}
        </button>
      </div>
    </Form>
  );
}

/**
 * For someone who already holds a ticket: there's nothing more to buy, so the page never offers
 * to pay. `paidAgain` is for the rare payment made anyway, such as a comp ticket given while they
 * were paying at Stripe; that order stays pending, and they ask the team for a refund.
 */
export function AlreadyRegisteredPage({ wording, name, paidAgain }: Page & { paidAgain: boolean }) {
  return (
    <>
      <h1>{wording["registered.title"]}</h1>
      <div role="status" className="mt-6 grid gap-3 rounded-lg border border-[#4C8C5A] bg-[#EAF5EC] p-4 dark:bg-[#17301C]">
        <p className="font-semibold">{fillIn(wording["registered.lead"]!, { edition: name })}</p>
        <p><Words text={wording[paidAgain ? "registered.again" : "registered.text"]!} /></p>
        <p>
          <Link to="/members" className="inline-block rounded-lg bg-brand-1f5f68 px-4 py-2 font-medium text-white">{wording["registered.button"]}</Link>
        </p>
      </div>
    </>
  );
}

/** After paying, or finishing with nothing to pay (`free`). */
export function ThankYouPage({ wording, name, free }: Page & { free: boolean }) {
  return (
    <>
      <h1>{wording["thanks.title"]}</h1>
      <div role="status" className="mt-6 grid gap-3">
        <p><Words text={fillIn(wording[free ? "thanks.free" : "thanks.paid"]!, { edition: name })} /></p>
        {wording["thanks.next"] && <p><Words text={wording["thanks.next"]} /></p>}
      </div>
      <p className="mt-6">
        <Link to="/members" className="rounded-lg bg-brand-1f5f68 px-4 py-2 font-medium text-white">{wording["thanks.button"]}</Link>
      </p>
    </>
  );
}
