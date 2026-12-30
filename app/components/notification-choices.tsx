type Choice = { key: string; label: string; help?: string };
type Column = { name: string; chosen: readonly string[] };

/**
 * Things someone can hear about, each with a checkbox for email and one for their phone. `phone` is
 * null while phone notifications aren't set up. `emailHidden` keeps the email choices in the form
 * without showing them, for when they don't apply but should be remembered.
 */
export function NotificationChoices({ caption, choices, email, phone, emailHidden = false }: { caption: string; choices: readonly Choice[]; email: Column; phone: Column | null; emailHidden?: boolean }) {
  const columns = [
    { ...email, title: "Email", hidden: emailHidden },
    ...(phone ? [{ ...phone, title: "Phone", hidden: false }] : []),
  ];
  return (
    <table className="w-full border-collapse text-left">
      <caption className="pb-1 text-left font-semibold">{caption}</caption>
      <thead>
        <tr className="text-sm">
          <td />
          {columns.map((column) => <th key={column.name} scope="col" hidden={column.hidden} className="w-16 pb-1 text-center font-medium">{column.title}</th>)}
        </tr>
      </thead>
      <tbody>
        {choices.map((choice) => (
          <tr key={choice.key} className="border-t border-brand-c9dadc dark:border-brand-24363b">
            <th scope="row" className="py-2.5 pr-3 font-normal">
              {choice.label}
              {choice.help && <span className="block text-sm opacity-80">{choice.help}</span>}
            </th>
            {columns.map((column) => (
              <td key={column.name} hidden={column.hidden} className="p-0 text-center align-middle">
                {/* The whole cell takes the tap. */}
                <label className="flex min-h-11 cursor-pointer items-center justify-center">
                  <input type="checkbox" name={column.name} value={choice.key} defaultChecked={column.chosen.includes(choice.key)}
                    aria-label={`${choice.label}: ${column.title.toLowerCase()}`} className="size-5" />
                </label>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
