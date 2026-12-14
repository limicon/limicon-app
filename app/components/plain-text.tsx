import { Fragment } from "react";

import { plainBlocks } from "~/lib/site-pages";

/** Plain text an admin wrote, as paragraphs and bullet lists (lib/site-pages.ts → plainBlocks). */
export function PlainText({ text }: { text: string }) {
  return (
    <>
      {plainBlocks(text).map((block, i) =>
        block.kind === "ul" ? (
          <ul key={i}>
            {block.items.map((item, j) => (
              <li key={j}>{item}</li>
            ))}
          </ul>
        ) : (
          <p key={i}>
            {block.text.split("\n").map((line, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                {line}
              </Fragment>
            ))}
          </p>
        ),
      )}
    </>
  );
}
