import { Link } from "react-router";

import { FaqAnswer } from "~/components/faq-answer";
import { PaperScroll } from "~/components/site-sections";
import { CONTACT_EVENT } from "~/components/site-footer";
import { servicesContext } from "~/context";
import { groupFaq } from "~/lib/faq";
import { listPublishedFaq } from "~/lib/faq.server";
import type { Route } from "./+types/faq";

export function meta({}: Route.MetaArgs) {
  return [{ title: "FAQ · Limicon" }, { name: "description", content: "Answers to common questions about Limicon." }];
}

export async function loader({ context }: Route.LoaderArgs) {
  // On the dock at night, like the home and About pages: the layout's menu turns white.
  return { entries: await listPublishedFaq(context.get(servicesContext).db()), look: "night" as const };
}

/**
 * The public FAQ (PUB-1), written on a paper scroll over the dock at night. The Organizing Team
 * writes it in the admin console.
 */
export default function Faq({ loaderData }: Route.ComponentProps) {
  const { entries } = loaderData;
  return (
    <main className="lc-night lc-night-pad lc-night-top">
      <div className="lc-wide mx-auto">
        <PaperScroll className="lc-faq">
          <h1>Frequently Asked Questions</h1>
          {entries.length === 0 ? (
            <p className="text-center">Questions and answers are on their way.</p>
          ) : (
            groupFaq(entries).filter((group) => group.entries.length > 0).map((group) => (
              <section key={group.id} aria-labelledby={`faq-${group.id}`}>
                <h2 id={`faq-${group.id}`}>{group.label}</h2>
                {group.entries.map((entry) => (
                  <details key={entry.id} id={`q${entry.id}`}>
                    <summary>{entry.question}</summary>
                    <div>
                      <FaqAnswer text={entry.answer} />
                    </div>
                  </details>
                ))}
              </section>
            ))
          )}
          <p className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[0.9em] text-[#5b4220]">
            Still have a question?
            {/* Opens the footer's Contact the Organizing Team letter; without JavaScript, the link opens it on the home page. */}
            <a
              href="/#contact"
              className="lc-btn lc-btn-gold"
              onClick={(e) => {
                e.preventDefault();
                dispatchEvent(new Event(CONTACT_EVENT));
              }}
            >
              Contact us
            </a>
          </p>
        </PaperScroll>
        {/* As far below the paper as the About page's Register: its section's padding plus the paper's. */}
        <p className="mt-[calc(var(--rh,56px)+40px)] flex justify-center">
          <Link to="/tickets" className="lc-btn lc-btn-gold min-w-44">Register</Link>
        </p>
      </div>
    </main>
  );
}
