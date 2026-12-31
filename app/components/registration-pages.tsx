import { Form, Link, useNavigation } from "react-router";

import { RegistrationFields } from "~/components/registration-fields";
import { SignInCodeForm, SignInForm } from "~/components/sign-in-form";
import { Words } from "~/components/words";
import type { RegistrationErrors, RegistrationField, RegistrationInput } from "~/lib/registration-form";
import { fillIn, type RegistrationWording } from "~/lib/registration-wording";
import { ARRIVED } from "~/lib/tunnel";

/**
 * What each registration page says, inside the tunnel's glass: `/tickets` shows them to registrants,
 * and the console's registration preview to admins, so what admins review is what people get.
 * `name` is the event's, such as "Limicon 2027".
 */
type Page = { wording: RegistrationWording; name: string };

const primary = "rounded-lg bg-brand-1f5f68 px-4 py-2 font-medium text-white disabled:opacity-60";
const outlined = "rounded-lg border border-brand-1f5f68 px-4 py-2 font-medium dark:border-brand-8cc7d3";

/** Where someone's email and its verification stand on a page that asks for one. */
type Sign = { googleEnabled: boolean; sentTo: string | null; error: string | null };

/** Whether they're new, asked first once there's an earlier Limicon to fill details in from. */
export function StartPage({ wording, name }: Page) {
  return (
    <>
      <h1>{fillIn(wording.title!, { edition: name })}</h1>
      <h2 className="mt-6 text-2xl font-semibold">{wording["start.question"]}</h2>
      {wording["start.text"] && <p className="mt-2"><Words text={wording["start.text"]} /></p>}
      <p className="mt-6 flex flex-wrap gap-3">
        <Link to="/tickets?new" className={primary}>{wording["start.new"]}</Link>
        <Link to="/tickets?returning" className={outlined}>{wording["start.returning"]}</Link>
      </p>
    </>
  );
}

/** Signing in before registering, so an account's details are filled in and its ticket is seen. */
export function ReturningPage({ wording, name, googleEnabled, sentTo, error }: Page & Sign) {
  if (sentTo) return <CheckEmail wording={wording} title={wording["sent.title"]!} text={wording["start.sent"]!} sentTo={sentTo} error={error} again="/tickets?returning" />;
  return (
    <>
      <h1>{fillIn(wording.title!, { edition: name })}</h1>
      <p className="mt-6"><Words text={wording["start.signIn"]!} /></p>
      <SignInForm googleEnabled={googleEnabled} error={error} submitLabel={wording["start.button"]!} />
      <p className="mt-6"><Link to="/tickets?new" className="underline">{wording["start.without"]}</Link></p>
    </>
  );
}

/**
 * Connecting an email, once everything else is done: verifying it creates the account, or opens
 * the one it already has, and gives it the ticket. `account` is someone already signed in, who
 * only confirms. `asked` is the address they last gave, to check or correct.
 */
export function ConnectPage({ wording, free, account, asked, googleEnabled, sentTo, error }: Page & Sign & { free: boolean; account: string | null; asked: string | null }) {
  const busy = useNavigation().state !== "idle";
  if (sentTo) return <CheckEmail wording={wording} title={wording["sent.title"]!} text={wording["connect.sent"]!} sentTo={sentTo} error={error} again="/tickets" />;
  return (
    <>
      <h1>{wording["connect.title"]}</h1>
      <p role="status" className="mt-6 font-medium"><Words text={wording[free ? "connect.free" : "connect.paid"]!} /></p>
      {account ? (
        <>
          <p className="mt-3"><Words text={wording["connect.account"]!} email={account} /></p>
          <Form method="post" className="mt-6">
            <button type="submit" name="intent" value="connect" disabled={busy} className={primary}>{wording["connect.accountButton"]}</button>
          </Form>
        </>
      ) : (
        <>
          <p className="mt-3"><Words text={wording["connect.text"]!} /></p>
          <SignInForm googleEnabled={googleEnabled} error={error} submitLabel={wording["connect.button"]!} email={asked} />
        </>
      )}
    </>
  );
}

/** The email is on its way: open its link, type its code, or go back to correct the address. */
function CheckEmail({ wording, title, text, sentTo, error, again }: { wording: RegistrationWording; title: string; text: string; sentTo: string; error: string | null; again: string }) {
  return (
    <>
      <h1>{title}</h1>
      <p role="status" className="mt-6"><Words text={text} email={sentTo} /></p>
      <SignInCodeForm email={sentTo} error={error} label={wording["sent.code"]!} submitLabel={wording["sent.verify"]!} />
      <p className="mt-6"><Link to={again} className="underline">{wording["sent.again"]}</Link></p>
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

/** One page of the registration form. `children`, such as the tickets, go before its fields. */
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
  step: "contact" | "questions" | "tickets";
  fields: RegistrationField[];
  input: RegistrationInput;
  errors: RegistrationErrors;
  email: string | null;
  prefilled: boolean;
  comp: boolean;
  children: React.ReactNode;
}) {
  const saving = useNavigation().state !== "idle";
  const intro = wording[step === "questions" ? "asked.intro" : step === "tickets" ? (comp ? "tickets.comp" : "tickets.intro") : comp ? "details.comp" : "details.intro"];
  return (
    <Form method="post" className="mt-6 grid gap-6" noValidate>
      {Object.keys(errors).length > 0 ? (
        <p role="alert" className="rounded-lg border border-[#B3261E] p-3 font-medium text-[#B3261E] dark:text-[#F2B8B5]">
          <Words text={wording.mistakes!} />
        </p>
      ) : prefilled ? (
        <p role="status" className="rounded-lg border border-[#4C8C5A] bg-[#EAF5EC] p-3 dark:bg-[#17301C]">
          {wording["returning.hello"] && <strong>{wording["returning.hello"]} </strong>}
          <Words text={wording["details.returning"]!} />
        </p>
      ) : (
        intro && <p className="max-w-[68ch]"><Words text={intro} /></p>
      )}

      {step === "contact" && !email && (
        <p>{wording["details.account"]} <Link to="/tickets?returning" className="underline">{wording["details.signIn"]}</Link></p>
      )}
      {children}
      <RegistrationFields wording={wording} fields={fields} input={input} errors={errors} email={email} withName={step === "contact"} />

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

/** For someone with an account, after paying, or finishing with nothing to pay (`free`). */
export function ThankYouPage({ wording, name, free }: Page & { free: boolean }) {
  return (
    <>
      <h1>{wording["thanks.title"]}</h1>
      <div role="status" className="mt-6 grid gap-3">
        <p><Words text={fillIn(wording[free ? "thanks.free" : "thanks.paid"]!, { edition: name })} /></p>
        {wording["thanks.onward"] && <p><Words text={wording["thanks.onward"]} /></p>}
      </div>
      <p className="mt-6">
        <Link to={ARRIVED} className={primary}>{wording["thanks.button"]}</Link>
      </p>
    </>
  );
}
