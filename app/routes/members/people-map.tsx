import { card } from "~/components/admin-ui";
import { PeopleHeader } from "~/components/people-tabs";
import { servicesContext } from "~/context";
import type { Route } from "./+types/people-map";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Network map · Members · Limicon" }];
}

export async function loader({ context }: Route.LoaderArgs) {
  return { userId: context.get(servicesContext).viewer!.userId };
}

/** The Network map tab (docs/feature-network-map.md). The map itself comes in a later step. */
export default function PeopleMap({ loaderData }: Route.ComponentProps) {
  return (
    <div>
      <PeopleHeader userId={loaderData.userId} intro="How Limicon’s members know each other." />
      <section className={card}>
        <h2 className="text-xl font-semibold">Coming soon</h2>
        <p className="mt-2 max-w-[68ch]">
          The network map will show members and the connections they’ve shared, so you can see who knows whom and find your
          way to new people.
        </p>
      </section>
    </div>
  );
}
