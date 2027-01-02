import { boxLegend } from "~/components/admin-ui";
import { LinkedText } from "~/components/linked-text";
import {
  LONG_MAX,
  marksOptional,
  NAME_MAX,
  SHORT_MAX,
  type RegistrationErrors,
  type RegistrationField,
  type RegistrationInput,
} from "~/lib/registration-form";
import { ORIGINAL_WORDING, type RegistrationWording } from "~/lib/registration-wording";

const control =
  "w-full rounded-lg border border-brand-9db5b9 bg-white px-3 py-2 dark:border-brand-3a5359 dark:bg-brand-0f1c1e aria-[invalid=true]:border-[#B3261E] disabled:opacity-80";

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1 text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]">
      {message}
    </p>
  );
}

function Section({ legend, children }: { legend: string; children: React.ReactNode }) {
  return (
    <fieldset className="grid gap-5 rounded-lg border border-brand-c9dadc bg-white p-5 dark:border-brand-24363b dark:bg-brand-12201f">
      <legend className={`${boxLegend} text-lg`}>{legend}</legend>
      {children}
    </fieldset>
  );
}

const autoComplete: Record<string, string> = {
  address: "street-address",
  city: "address-level2",
  region: "address-level1",
  country: "country-name",
};

/**
 * The registration form's fields as registrants see them: the name, then each field
 * admins set up, with a headline starting a new section. `withName` leaves the name out, for the
 * pages after it's given. Only someone with an account has an `email` to show. `preview` draws the form for admins, with nothing to
 * fill in.
 */
export function RegistrationFields({
  wording = ORIGINAL_WORDING,
  fields,
  input,
  errors = {},
  email,
  withName = true,
  preview = false,
}: {
  wording?: RegistrationWording;
  fields: RegistrationField[];
  input: RegistrationInput;
  errors?: RegistrationErrors;
  email: string | null;
  withName?: boolean;
  preview?: boolean;
}) {
  const err = (name: string) => (errors[name] ? { "aria-invalid": true, "aria-describedby": `${name}-error` } : {});
  const id = (name: string) => (preview ? `preview-${name}` : name);

  const sections: { legend: string; fields: RegistrationField[] }[] = [{ legend: wording["about.heading"]!, fields: [] }];
  for (const f of fields) {
    if (f.kind === "headline") sections.push({ legend: f.label, fields: [] });
    else sections.at(-1)!.fields.push(f);
  }

  const renderField = (f: RegistrationField) => {
    if (f.kind === "paragraph") {
      return <p key={f.key} className="-mt-1 text-sm whitespace-pre-line"><LinkedText text={f.label} /></p>;
    }
    if (f.kind === "checkbox") {
      return (
        <div key={f.key}>
          <label className="flex gap-3">
            <input
              type="checkbox"
              name={f.key}
              defaultChecked={input.answers[f.key] === true}
              required={f.required}
              disabled={preview}
              className="mt-1 size-4 shrink-0"
              {...err(f.key)}
            />
            <span>
              {f.label} {marksOptional(f) && <span className="opacity-80">(optional)</span>}
            </span>
          </label>
          {f.help && <p className="ml-7 text-sm">{f.help}</p>}
          {f.linkUrl && (
            // A new tab, so the answers typed so far stay on this page.
            <a href={f.linkUrl} target="_blank" rel="noopener" className="ml-7 text-sm underline">
              {f.linkText ?? "Read more"} (opens in a new tab)
            </a>
          )}
          <FieldError id={`${f.key}-error`} message={errors[f.key]} />
        </div>
      );
    }
    const props = {
      id: id(f.key),
      name: f.key,
      defaultValue: typeof input.answers[f.key] === "string" ? (input.answers[f.key] as string) : "",
      required: f.required,
      disabled: preview,
      autoComplete: autoComplete[f.key],
      className: control,
      ...err(f.key),
    };
    return (
      <div key={f.key}>
        <label htmlFor={id(f.key)} className="block font-medium">
          {f.label} {marksOptional(f) && <span className="font-normal">(optional)</span>}
        </label>
        {f.help && <p className="text-sm">{f.help}</p>}
        {f.kind === "short" ? (
          <input type="text" maxLength={SHORT_MAX} {...props} />
        ) : (
          <textarea rows={f.key === "address" ? 3 : 2} maxLength={LONG_MAX} {...props} />
        )}
        <FieldError id={`${f.key}-error`} message={errors[f.key]} />
      </div>
    );
  };

  return (
    <>
      {sections.map((section, i) =>
        i === 0 ? withName && (
          <Section key="about-you" legend={section.legend}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor={id("firstName")} className="block font-medium">{wording["about.firstName"]}</label>
                <input id={id("firstName")} name="firstName" type="text" autoComplete="given-name" maxLength={NAME_MAX} required disabled={preview} defaultValue={input.firstName} className={control} {...err("firstName")} />
                <FieldError id="firstName-error" message={errors.firstName} />
              </div>
              <div>
                <label htmlFor={id("lastName")} className="block font-medium">{wording["about.lastName"]}</label>
                <input id={id("lastName")} name="lastName" type="text" autoComplete="family-name" maxLength={NAME_MAX} required disabled={preview} defaultValue={input.lastName} className={control} {...err("lastName")} />
                <FieldError id="lastName-error" message={errors.lastName} />
              </div>
            </div>
            {email && (
              <div>
                <p className="font-medium">Email</p>
                <p className="wrap-anywhere">{email}</p>
                {wording["about.email"] && <p className="text-sm whitespace-pre-line"><LinkedText text={wording["about.email"]} /></p>}
              </div>
            )}
            {section.fields.map(renderField)}
          </Section>
        ) : (
          <Section key={`${section.legend}-${i}`} legend={section.legend}>
            {section.fields.length ? section.fields.map(renderField) : <span />}
          </Section>
        ),
      )}
    </>
  );
}
