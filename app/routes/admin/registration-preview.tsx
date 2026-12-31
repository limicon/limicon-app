import { useEffect, useRef, useState } from "react";
import { data, Link, useBeforeUnload, useBlocker, useFetcher, useSearchParams, type ShouldRevalidateFunctionArgs } from "react-router";

import { FieldError, inputClass, primaryButton, secondaryButton } from "~/components/admin-ui";
import { LinkedText } from "~/components/linked-text";
import { AlreadyRegisteredPage, AnswersForm, ClosedPage, ConnectPage, ReturningPage, StartPage, ThankYouPage } from "~/components/registration-pages";
import { Payment, RegistrationProgressBar, TicketChoices, type StepId, type Tier } from "~/components/registration-steps";
import { TunnelPage } from "~/components/tunnel-scene";
import { Words } from "~/components/words";
import { listTiers } from "~/lib/admin.server";
import { editionFor } from "~/lib/current-edition.server";
import { blankRegistration, checkRegistrationForm, splitFields, type RegistrationField } from "~/lib/registration-form";
import { getRegistrationFields } from "~/lib/registration.server";
import {
  checkRegistrationWording,
  EDITOR_BACK,
  fillIn,
  FIRST_PREVIEW_STEP,
  mayEditRegistration,
  PREVIEW_STEPS,
  textsOn,
  TOKENS,
  tokensIn,
  type PreviewStep,
  type RegistrationText,
  type RegistrationWording,
} from "~/lib/registration-wording";
import { getRegistrationWording, saveRegistrationWording } from "~/lib/registration-wording.server";
import { TOUR_STOPS } from "~/lib/tour-stops";
import { requireAdmin } from "~/middleware/services.server";
import type { Route } from "./+types/registration-preview";

/** Any admin may look; changing the wording takes `website` or `settings`, which the action checks. */
export const middleware: Route.MiddlewareFunction[] = [requireAdmin];

export function meta({}: Route.MetaArgs) {
  return [{ title: "Registration · Admin · Limicon" }];
}

export async function loader({ context, params }: Route.LoaderArgs) {
  const { services, edition, path } = await editionFor(context, params.year);
  const db = services.db();
  const [fields, tiers, wording, privileges] = await Promise.all([
    getRegistrationFields(db, edition.id),
    listTiers(db, edition.id),
    getRegistrationWording(db),
    services.privileges(),
  ]);
  return {
    name: `Limicon ${edition.year}`,
    path,
    fields,
    tiers: tiers.map(({ id, name, priceCents }): Tier => ({ id, name, priceCents })),
    wording,
    canEdit: mayEditRegistration(privileges),
    // The questions, tickets and emails each have a page of their own, for roles that open it.
    canSettings: privileges.has("settings"),
    canEmails: privileges.has("admin") || privileges.has("email"),
    googleEnabled: services.settings.googleSignInEnabled,
  };
}

/** Saves the texts that were changed. Nothing else on the page is ever sent. */
export async function action({ context, params, request }: Route.ActionArgs) {
  const { services } = await editionFor(context, params.year);
  if (!mayEditRegistration(await services.privileges())) {
    throw new Response("Your admin role doesn't include editing the registration wording. Ask an admin who manages roles.", { status: 403 });
  }
  const form = await request.formData();
  const checked = checkRegistrationWording(form);
  if (!checked.ok) return data({ ok: false as const, errors: checked.errors }, { status: 400 });
  await saveRegistrationWording(services.db(), checked, services.viewer!.userId);
  return { ok: true as const, errors: {} as Record<string, string> };
}

/** Moving between steps only changes the address, and everything's already here. */
export function shouldRevalidate({ currentUrl, nextUrl, formMethod, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
  return !formMethod && currentUrl.pathname === nextUrl.pathname && currentUrl.search !== nextUrl.search ? false : defaultShouldRevalidate;
}

/**
 * Registration as people go through it, for admins to read: every step, and the versions of it that
 * different people see, drawn by the same components as the real pages. Buttons move on to the next
 * step; nothing typed is checked, kept or sent. Edit wording lists the step's texts beside it, and
 * the page follows as they're typed.
 */
export default function RegistrationPreview({ loaderData }: Route.ComponentProps) {
  const { name, path, canEdit, canSettings } = loaderData;
  const [params, setParams] = useSearchParams();
  const indexOf = (id: string | null) => PREVIEW_STEPS.findIndex((s) => s.id === id);
  const at = indexOf(params.get("step")) < 0 ? indexOf(FIRST_PREVIEW_STEP) : indexOf(params.get("step"));
  const step = PREVIEW_STEPS[at]!;
  const versions: readonly (readonly [string, string])[] = step.versions;
  const version = (versions.find(([id]) => id === params.get("version")) ?? versions[0]!)[0];
  const [editing, setEditing] = useState(canEdit && params.has("edit"));
  const { edits, edit, save, saving, errors, saved, dirty } = useWordingEdits();
  const from = params.get("from") ?? "";
  const back = Object.hasOwn(EDITOR_BACK, from)
    ? EDITOR_BACK[from as keyof typeof EDITOR_BACK]
    : canSettings ? { to: `${path}/tickets#registration`, label: "Tickets" } : { to: "/admin", label: "Admin" };
  const wording: RegistrationWording = { ...loaderData.wording, ...edits };

  const show = (to: PreviewStep, as?: string) =>
    setParams((now) => {
      const next = new URLSearchParams(now);
      next.set("step", to);
      if (as) next.set("version", as);
      else next.delete("version");
      return next;
    }, { replace: true });
  const comp = version.startsWith("comp");
  const next = () => {
    if (step.id === "contact" && comp) return show("tickets", "comp");
    // A free ticket has no payment step.
    if (step.id === "tickets" && comp) return show("thanks", "free");
    if (step.id === "payment" && version === "free") return show("connect", "free");
    // Verifying an email leads straight to the welcome. The thank you is for people with an account.
    if (step.id === "connect") return show("tour");
    const to = PREVIEW_STEPS[at + 1];
    if (to) show(to.id);
  };

  // The pages' own buttons and links lead on through the preview instead of to the real thing.
  const onClickCapture = (event: React.MouseEvent) => {
    const el = (event.target as Element).closest<HTMLButtonElement | HTMLAnchorElement>("button[type=submit], a[href]");
    if (!el) return;
    const href = el.getAttribute("href");
    if (href !== null && !/^\/(tickets|members)\b/.test(href)) return;
    event.preventDefault();
    event.stopPropagation();
    if (href?.endsWith("?returning")) show("start", "returning");
    else if (href === "/tickets") show("connect");
    else if (href?.startsWith("/tickets")) show(href.includes("step=tickets") ? "tickets" : "contact");
    else if (el.getAttribute("value") === "coupon") show("payment", "coupon");
    else if (step.id === "start" && version === "returning") show("start", "sent");
    else if (step.id === "start") show("contact", "returning");
    else if (step.id === "connect" && (version === "paid" || version === "free")) show("connect", "sent");
    else next();
  };

  const current = step.id === "thanks" || step.id === "tour" ? "connect" : step.id;
  const steps: StepId = current === "start" ? "contact" : current;
  return (
    <div className={`lc-preview ${editing ? "lc-preview-open" : ""}`}>
      <header className="lc-preview-bar flex min-h-16 flex-wrap items-center gap-x-3 gap-y-2 bg-brand-15383f px-4 py-2 text-white">
        <Link to={back.to} className="text-sm underline">← {back.label}</Link>
        <strong>Registration</strong>
        <span className="text-sm max-xl:sr-only">Nothing you fill in is saved or charged</span>
        <div className="ml-auto flex flex-wrap items-center gap-2 text-sm">
          <select aria-label="Step" value={step.id} onChange={(event) => show(event.target.value as PreviewStep)} className={pick}>
            {PREVIEW_STEPS.map((s, i) => <option key={s.id} value={s.id}>{i + 1}. {s.label}</option>)}
          </select>
          {versions.length > 1 && (
            <select aria-label="What this person sees" value={version} onChange={(event) => show(step.id, event.target.value)} className={pick}>
              {versions.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          )}
          <button type="button" disabled={at === 0} onClick={() => show(PREVIEW_STEPS[at - 1]!.id)} className={barButton}>Back</button>
          <button type="button" disabled={at === PREVIEW_STEPS.length - 1} onClick={next} className={barButton}>Next</button>
          {canEdit && (
            <button type="button" aria-expanded={editing} onClick={() => setEditing(!editing)} className="rounded-lg bg-warm-f3e6d7 px-3 py-1.5 font-semibold text-brand-15383f">
              {editing ? "Close wording" : "Edit wording"}
            </button>
          )}
        </div>
      </header>
      <div onClickCapture={onClickCapture} onSubmitCapture={(event) => { event.preventDefault(); event.stopPropagation(); }}>
        <TunnelPage
          preview
          step={current}
          progress={<RegistrationProgressBar current={steps} reached={steps} comp={comp} guest={!comp} onStep={(to) => show(to)} />}
        >
          <StepPage key={`${step.id}-${version}`} {...loaderData} step={step.id} version={version} wording={wording} name={name} />
        </TunnelPage>
      </div>
      {editing && (
        <section aria-label="Edit wording" className="lc-preview-edit bg-white text-brand-15383f shadow-2xl dark:bg-brand-12201f dark:text-brand-e3eef0">
          <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-brand-c9dadc bg-white px-5 py-3 dark:border-brand-24363b dark:bg-brand-12201f">
            <h2 className="mr-auto text-lg font-semibold">{step.label}</h2>
            <span role="status" className="text-sm">
              {Object.keys(errors).length > 0 ? "Not saved. See what's marked." : dirty ? "Not saved yet" : saved ? "Saved. It's on the site now." : ""}
            </span>
            <button type="button" disabled={!dirty || saving} onClick={save} className={primaryButton}>{saving ? "Saving…" : "Save"}</button>
          </div>
          <div className="grid gap-5 p-5">
            {/* A text on another step may be what's wrong. */}
            {Object.keys(errors).filter((key) => !textsOn(step.id).some((item) => item.key === key)).length > 0 && (
              <p role="alert" className="text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]">A text on another step needs fixing too.</p>
            )}
            <Elsewhere step={step.id} {...loaderData} />
            {textsOn(step.id).map((item) => (
              <TextBox
                key={item.key}
                item={item}
                value={wording[item.key]!}
                error={errors[item.key]}
                onChange={(value) => edit(item.key, value, loaderData.wording[item.key]!)}
                // Editing a text brings up a page that shows it.
                onFocus={() => item.on && !item.on.includes(version) && show(step.id, item.on[0])}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

const pick = "rounded-lg border border-white/40 bg-brand-15383f px-2 py-1.5 text-white";
const barButton = "rounded-lg border border-white/50 px-3 py-1.5 font-semibold disabled:opacity-40";

/** Edits not saved yet, across every step, and saving them. Leaving with some asks first. */
function useWordingEdits() {
  const fetcher = useFetcher<typeof action>();
  const [edits, setEdits] = useState<Record<string, string>>({});
  const sent = useRef<Record<string, string>>({});
  const dirty = Object.keys(edits).length > 0;
  const saving = fetcher.state !== "idle";
  const result = fetcher.data;
  useEffect(() => {
    // Once the page has the saved wording, drop the edits it now holds, but not any typed meanwhile.
    if (saving || !result?.ok) return;
    setEdits((now) => Object.fromEntries(Object.entries(now).filter(([key, value]) => sent.current[key] !== value)));
  }, [saving, result]);

  useBeforeUnload((event) => {
    if (dirty) event.preventDefault();
  });
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (window.confirm("Leave without saving your changes?")) blocker.proceed();
    else blocker.reset();
  }, [blocker]);

  return {
    edits,
    dirty,
    saving,
    saved: result?.ok === true,
    errors: result?.errors ?? {},
    edit: (key: string, value: string, was: string) =>
      setEdits(({ [key]: _, ...rest }) => (value === was ? rest : { ...rest, [key]: value })),
    save: () => {
      sent.current = edits;
      void fetcher.submit(edits, { method: "post" });
    },
  };
}

function TextBox({ item, value, error, onChange, onFocus }: { item: RegistrationText; value: string; error?: string; onChange: (value: string) => void; onFocus: () => void }) {
  const id = `text-${item.key}`;
  const props = {
    id,
    value,
    onFocus,
    onChange: (event: { target: { value: string } }) => onChange(event.target.value),
    className: `${inputClass} mt-1`,
    "aria-describedby": `${id}-note`,
    ...(error ? { "aria-invalid": true } : {}),
  };
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-semibold">{item.label}</label>
        {value !== item.text && (
          <button type="button" onClick={() => onChange(item.text)} aria-label={`Use the original for “${item.label}”`} className="shrink-0 text-xs underline">Use the original</button>
        )}
      </div>
      {item.long ? <textarea rows={Math.min(9, 2 + Math.ceil(value.length / 48))} {...props} /> : <input type="text" {...props} />}
      <p id={`${id}-note`} className="mt-1 text-xs opacity-80">
        {[item.note, ...tokensIn(item).map((token) => `${token} becomes ${TOKENS[token]}.`), item.optional && "Leave it blank to take it off the page."].filter(Boolean).join(" ")}
      </p>
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

/** What else is on the step, and where admins change it. */
function Elsewhere({ step, path, canSettings, canEmails }: { step: PreviewStep; path: string; canSettings: boolean; canEmails: boolean }) {
  const links = [
    canSettings && (step === "contact" || step === "questions" || step === "tickets") && { to: `${path}/form`, label: "Edit the form's questions" },
    canSettings && (step === "tickets" || step === "payment") && { to: `${path}/tickets`, label: "Edit ticket names and prices" },
    canEmails && (step === "connect" || step === "thanks") && { to: "/admin/automations", label: "Edit the emails people get" },
  ].filter((link) => !!link);
  if (step === "start") {
    return (
      <p className="rounded-lg border border-[#C9A227] bg-[#FFF8E1] p-3 text-sm dark:bg-[#3A3214]">
        People are asked this only once someone has registered here for an earlier Limicon. Until then, registration opens on Contact info.
      </p>
    );
  }
  if (links.length === 0) return null;
  return (
    <p className="flex flex-wrap gap-2">
      {links.map((link) => <Link key={link.to} to={link.to} className={secondaryButton}>{link.label}</Link>)}
    </p>
  );
}

const SAMPLE_EMAIL = "name@example.org";
/** What a returning attendee's contact details start from. */
const SAMPLE_ANSWERS: Record<string, string> = { address: "12 Lake Street", city: "Toronto", region: "Ontario", country: "Canada" };
const SAMPLE_TIER: Tier = { id: 0, name: "Example", priceCents: 10_000 };
function StepPage({ step, version, wording, name, fields, tiers, googleEnabled }: {
  step: PreviewStep;
  version: string;
  wording: RegistrationWording;
  name: string;
  fields: RegistrationField[];
  tiers: Tier[];
  googleEnabled: boolean;
}) {
  const page = { wording, name };
  const sign = { googleEnabled, sentTo: version === "sent" ? SAMPLE_EMAIL : null, error: null };
  if (step === "start") {
    if (version === "new") return <StartPage {...page} />;
    if (version !== "closed") return <ReturningPage {...page} {...sign} />;
    return (
      <>
        <ClosedPage {...page} />
        <section className="mt-8 rounded-lg border border-brand-c9dadc p-5">
          <p className="text-sm opacity-80">The pop-up when someone chooses Register on the website:</p>
          <h2 className="mt-3 text-2xl">{wording["closed.title"]}</h2>
          <p className="mt-2 whitespace-pre-line"><LinkedText text={wording["closed.list"]!} /></p>
        </section>
      </>
    );
  }
  if (step === "contact" || step === "questions" || step === "tickets") {
    const shown = splitFields(fields)[step];
    const comp = version.startsWith("comp");
    const returning = version.endsWith("returning");
    const blank = blankRegistration(shown);
    const input = returning
      ? { firstName: "Robin", lastName: "Example", answers: { ...blank.answers, ...Object.fromEntries(Object.entries(SAMPLE_ANSWERS).filter(([key]) => key in blank.answers)) } }
      : blank;
    const checked = version === "mistakes" ? checkRegistrationForm(input, shown) : null;
    return (
      <>
        <h1>{fillIn(wording.title!, { edition: name })}</h1>
        <AnswersForm wording={wording} step={step} fields={shown} input={input} errors={checked && !checked.ok ? checked.errors : {}} email={comp || returning ? SAMPLE_EMAIL : null} prefilled={returning} comp={comp}>
          {step === "tickets" && !comp && <TicketChoices wording={wording} tiers={version === "unpriced" ? [] : tiers} chosen={null} missing={version === "mistakes"} />}
        </AnswersForm>
      </>
    );
  }
  if (step === "payment") {
    const off = version === "coupon" ? 50 : version === "free" ? 100 : null;
    return (
      <>
        <h1>{fillIn(wording.title!, { edition: name })}</h1>
        <Payment
          wording={wording}
          tier={version === "unpriced" ? null : (tiers.find((tier) => tier.priceCents > 0) ?? SAMPLE_TIER)}
          selling={version !== "not-selling"}
          error={null}
          coupon={off === null ? null : { code: "EXAMPLE", kind: "percent", value: off }}
          couponError={null}
          cancelled={version === "cancelled"}
          processing={version === "processing"}
          guest
        />
      </>
    );
  }
  if (step === "thanks") {
    return version === "paid" || version === "free"
      ? <ThankYouPage {...page} free={version === "free"} />
      : <AlreadyRegisteredPage {...page} paidAgain={version === "again"} />;
  }
  if (step === "connect") {
    return <ConnectPage {...page} {...sign} free={version === "free"} account={version === "signed-in" ? SAMPLE_EMAIL : null} asked={null} />;
  }
  return <Welcome wording={wording} />;
}

/** Everything after registering, as a list to read: the welcome, the offer of a tour and each of its cards. */
function Welcome({ wording }: { wording: RegistrationWording }) {
  const cards = [
    { title: fillIn(wording["tour.ask.title"]!, { experience: "Dreamy" }), text: wording["tour.ask.text"]!, foot: [wording["tour.ask.yes"]!, wording["tour.ask.no"]!] },
    ...TOUR_STOPS.map((stop, i) => ({
      title: wording[`tour.${stop.id}.title`]!,
      text: wording[`tour.${stop.id}.text`]!,
      foot: i === TOUR_STOPS.length - 1 ? [wording["tour.finish"]!] : [],
    })),
  ];
  return (
    <>
      <h1>{wording["welcome.title"]}</h1>
      <p className="mt-3">{wording["welcome.question"]}</p>
      <ol className="mt-6 grid gap-3">
        {cards.map((card, i) => (
          <li key={i} className="rounded-lg border border-brand-c9dadc p-4">
            <p className="text-sm opacity-80">{i === 0 ? "Before the tour" : `${i} of ${TOUR_STOPS.length}`}</p>
            <h2 className="text-xl">{card.title}</h2>
            <p className="mt-1"><Words text={card.text} /></p>
            {card.foot.length > 0 && <p className="mt-2 text-sm opacity-80">{card.foot.length > 1 ? "Buttons" : "Button"}: {card.foot.join(" · ")}</p>}
          </li>
        ))}
      </ol>
    </>
  );
}
