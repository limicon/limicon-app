import { useState } from "react";

import { AddedFormProvider, AddedQuestions, AddedSections, useRequired, useShown } from "~/components/added-questions";
import { card, FieldError, inputClass, secondaryButton } from "~/components/admin-ui";
import { required } from "~/components/feedback-questions";
import { ImageUploadField } from "~/components/image-upload-field";
import { LinkedText } from "~/components/linked-text";
import { Avatar } from "~/components/profile-ui";
import type { AddedAnswer, FormAdditions } from "~/lib/form-builder";
import { relabel, type Wording } from "~/lib/form-wording";
import { mediaUrl } from "~/lib/media";
import {
  countWords,
  LOOKING_FOR_OPTIONS,
  LOOKING_FOR_OTHER_MAX,
  PROJECT_LINK_MAX,
  STITCH_DESCRIPTION_WORDS,
  STITCH_TITLE_MAX,
  type ApplicationInput,
} from "~/lib/stitchfest";

/** An application's photo, or without one the member's profile picture, both the same size. */
export function StitchPhoto({ stitch }: { stitch: { imageKey: string | null; name: string; avatarKey: string | null } }) {
  if (!stitch.imageKey) return <Avatar name={stitch.name} avatarKey={stitch.avatarKey} className="size-20 text-2xl sm:size-32 sm:text-4xl" />;
  return <img src={mediaUrl(stitch.imageKey)} alt="" loading="lazy" className="size-20 shrink-0 rounded-lg border border-brand-c9dadc object-cover sm:size-32 dark:border-brand-24363b" />;
}

const label = "block font-medium";
const help = "block text-sm whitespace-pre-line opacity-80";

type Props = {
  wording: Wording;
  additions: FormAdditions;
  name: string;
  email: string | null;
  input?: ApplicationInput;
  added?: AddedAnswer[];
  errors?: Record<string, string>;
  /** The console's preview, where nothing uploads. */
  preview?: boolean;
};

/**
 * The Stitchfest Application's questions, in the wording admins set (app/lib/form-wording.ts), with
 * the questions and sections they added, inside the caller's `<form>`. The member's name and email
 * are filled in from their account.
 */
export function StitchFields(props: Props) {
  return (
    <AddedFormProvider formId="stitchfest" additions={props.additions} saved={props.added} errors={props.errors} initial={{ lookingFor: props.input?.lookingFor }}>
      <Fields {...props} />
    </AddedFormProvider>
  );
}

function Fields({ wording: w, name, email, input, errors = {}, preview }: Props) {
  const shown = useShown();
  const needed = useRequired();
  const [words, setWords] = useState(() => countWords(input?.description ?? ""));
  const [other, setOther] = useState(input?.lookingFor.includes("other") ?? false);
  const over = words > STITCH_DESCRIPTION_WORDS;
  /** A field's ids and state, tied to its hint and its problem. */
  const field = (key: string, hints: string[] = []) => ({
    id: key,
    name: key,
    "aria-invalid": errors[key] ? true : undefined,
    "aria-describedby": [...hints, ...(errors[key] ? [`${key}-error`] : [])].join(" ") || undefined,
  });
  return (
    <>
      <p className="max-w-[68ch] whitespace-pre-line"><LinkedText text={w.intro!} /></p>
      <p className="text-sm">{required} marks a question that needs an answer.</p>
      <dl className={`${card} grid gap-4 sm:grid-cols-2`}>
        <div>
          <dt className="font-medium">Name</dt>
          <dd className="wrap-anywhere">{name}</dd>
        </div>
        <div>
          <dt className="font-medium">Email</dt>
          <dd className="wrap-anywhere">{email}</dd>
          <dd className="text-sm opacity-80">Only the Organizing Team sees it.</dd>
        </div>
      </dl>

      <div className={`${card} grid gap-2`}>
        <label htmlFor="title" className={label}>{w.title}{required}</label>
        <span id="title-help" className={help}>{w["title.help"]}</span>
        <input {...field("title", ["title-help"])} type="text" required maxLength={STITCH_TITLE_MAX} defaultValue={input?.title} className={inputClass} />
        <FieldError id="title-error" message={errors.title} />
      </div>

      {shown("photo") && (
        <div className={`${card} grid gap-2`}>
          <span id="photo-label" className={label}>{w.photo}{needed("photo") && required}</span>
          <span id="photo-help" className={help}>{w["photo.help"]}</span>
          {preview ? (
            <div><button type="button" disabled className={`${secondaryButton} opacity-60`}>Upload a photo</button></div>
          ) : (
            <ImageUploadField
              name="photo"
              initialKey={input?.photo || null}
              label="Your stitch's photo"
              endpoint="/upload/photo"
              uploadLabel="Upload a photo"
              help="Any photo your phone or computer can open. Next, you'll zoom and place it in the square members see."
              previewClassName="size-40"
              crop="square"
              describedBy="photo-label photo-help"
            />
          )}
          <FieldError id="photo-error" message={errors.photo} />
        </div>
      )}

      <div className={`${card} grid gap-2`}>
        <label htmlFor="description" className={label}>{w.description}{required}</label>
        <span id="description-help" className={help}>{w["description.help"]}</span>
        <textarea
          {...field("description", ["description-help", "description-words"])}
          rows={6}
          required
          defaultValue={input?.description}
          onChange={(event) => setWords(countWords(event.target.value))}
          className={inputClass}
        />
        <span id="description-words" aria-live={over ? "polite" : "off"} className={`text-sm ${over ? "font-semibold text-[#B3261E] dark:text-[#F2B8B5]" : "opacity-80"}`}>
          {words} of {STITCH_DESCRIPTION_WORDS} words{over && ". Shorten it before you submit."}
        </span>
        <FieldError id="description-error" message={errors.description} />
      </div>

      <fieldset className={card} aria-describedby={`lookingFor-help${errors.lookingFor ? " lookingFor-error" : ""}`}>
        <legend className={`${label} float-left w-full`}>{w.lookingFor}{required}</legend>
        <div className="clear-left grid gap-2 pt-2">
          <span id="lookingFor-help" className={help}>{w["lookingFor.help"]}</span>
          {relabel(LOOKING_FOR_OPTIONS, w, "lookingFor").map((option) => (
            <div key={option.key} className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  name="lookingFor"
                  value={option.key}
                  defaultChecked={input?.lookingFor.includes(option.key)}
                  onChange={option.key === "other" ? (event) => setOther(event.target.checked) : undefined}
                  className="mt-1 size-4 shrink-0"
                />
                <span>{option.label}</span>
              </label>
              {option.key === "other" && other && (
                <input
                  {...field("lookingForOther")}
                  type="text"
                  aria-label="What else you're looking for"
                  maxLength={LOOKING_FOR_OTHER_MAX}
                  defaultValue={input?.lookingForOther}
                  className={`${inputClass} min-w-0 flex-1 basis-56`}
                />
              )}
            </div>
          ))}
          <FieldError id="lookingForOther-error" message={errors.lookingForOther} />
          <FieldError id="lookingFor-error" message={errors.lookingFor} />
        </div>
      </fieldset>

      {shown("link") && (
        <div className={`${card} grid gap-2`}>
          <label htmlFor="link" className={label}>{w.link}{needed("link") && required}</label>
          <input {...field("link")} type="text" inputMode="url" placeholder="https://" maxLength={PROJECT_LINK_MAX} defaultValue={input?.link} className={inputClass} />
          <FieldError id="link-error" message={errors.link} />
        </div>
      )}
      <AddedQuestions slot="stitch" />
      <AddedSections slot="stitch" />
    </>
  );
}
