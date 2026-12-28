import { AddedFormProvider, AddedQuestions, AddedSections } from "~/components/added-questions";
import { LinkedText } from "~/components/linked-text";
import { CUSTOM, CUSTOM_SLOT, hasRequired, type AddedAnswer, type FormAdditions } from "~/lib/form-builder";

const star = <span aria-hidden="true" className="text-[#B3261E] dark:text-[#F2B8B5]">*</span>;

/**
 * A form made from scratch (app/lib/custom-forms.ts) as members see it: the text under its title,
 * then its questions and sections, inside the caller's `<form>`.
 */
export function CustomFormFields({
  intro,
  additions,
  saved,
  errors,
}: {
  intro: string;
  additions: FormAdditions;
  saved?: AddedAnswer[];
  errors?: Record<string, string>;
}) {
  return (
    <AddedFormProvider formId={CUSTOM} additions={additions} saved={saved} errors={errors}>
      {intro && <p className="max-w-[68ch] whitespace-pre-line"><LinkedText text={intro} /></p>}
      <p className="text-sm">
        {hasRequired(additions) ? <>{star} marks a question that needs an answer.</> : "Every question is optional."}
      </p>
      <AddedQuestions slot={CUSTOM_SLOT} />
      <AddedSections slot={CUSTOM_SLOT} />
    </AddedFormProvider>
  );
}
