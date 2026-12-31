import postgres from "postgres";
import { afterAll, describe, expect, test } from "vitest";

import { LOCAL_DATABASE_URL } from "../local";

// Runs against the local Supabase database from `npm run db:start`.
const sql = postgres(LOCAL_DATABASE_URL, { max: 1, onnotice: () => {} });

afterAll(() => sql.end());

/** Runs `work` in a transaction that is always rolled back, so tests leave no rows behind. */
async function inRolledBackTransaction(work: (tx: postgres.TransactionSql) => Promise<void>) {
  const rollback = new Error("rollback");
  await expect(
    sql.begin(async (tx) => {
      await work(tx);
      throw rollback;
    }),
  ).rejects.toBe(rollback);
}

describe("row-level security backstop", () => {
  test("every public table has RLS enabled and no policies", async () => {
    const tables = await sql<{ tablename: string; rowsecurity: boolean }[]>`
      select tablename, rowsecurity from pg_tables where schemaname = 'public'
    `;
    expect(tables.length).toBeGreaterThan(0);
    expect(tables.filter((t) => !t.rowsecurity).map((t) => t.tablename)).toEqual([]);

    const policies = await sql`
      select tablename, policyname from pg_policies where schemaname = 'public'
    `;
    expect(policies).toEqual([]);
  });

  test("the Data API's roles read no rows from any public table", async () => {
    await inRolledBackTransaction(async (tx) => {
      // Gives every table at least one row, so an empty result means access was blocked.
      const [user] = await tx<{ id: string }[]>`
        insert into auth.users (id, email, aud, role, email_confirmed_at)
        values (gen_random_uuid(), 'rls-test@example.org', 'authenticated', 'authenticated', now())
        returning id
      `;
      const [edition] = await tx<{ id: number }[]>`
        insert into public.editions (year) values (2107) returning id
      `;
      await tx`
        insert into public.admin_permissions (profile_id, permission)
        values (${user!.id}, 'full')
      `;
      const [tier] = await tx<{ id: number }[]>`
        insert into public.ticket_tiers (edition_id, name, price_cents)
        values (${edition!.id}, 'Test tier', 5000)
        returning id
      `;
      await tx`
        insert into public.tickets (profile_id, edition_id, tier_id, status, amount_paid_cents)
        values (${user!.id}, ${edition!.id}, ${tier!.id}, 'paid', 5000)
      `;
      await tx`
        insert into public.registrations (profile_id, edition_id, tier_id)
        values (${user!.id}, ${edition!.id}, ${tier!.id})
      `;
      await tx`
        insert into public.admin_invitations (email, permission)
        values ('invited-admin@example.org', 'full')
      `;
      const [session] = await tx<{ id: string }[]>`
        insert into public.sessions (edition_id, title, time_zone)
        values (${edition!.id}, 'Test session', 'America/Toronto')
        returning id
      `;
      await tx`
        insert into public.session_hosts (session_id, profile_id, role)
        values (${session!.id}, ${user!.id}, 'host')
      `;
      await tx`
        insert into public.host_guideline_acceptances (profile_id, edition_id)
        values (${user!.id}, ${edition!.id})
      `;
      await tx`
        insert into public.session_rsvps (session_id, profile_id, status)
        values (${session!.id}, ${user!.id}, 'registered')
      `;
      await tx`
        insert into public.registration_answers (profile_id, edition_id, question, answer)
        values (${user!.id}, ${edition!.id}, 'city', 'Toronto')
      `;
      await tx`
        insert into public.edition_links (edition_id, label, url)
        values (${edition!.id}, 'Miro', 'https://miro.com/')
      `;
      await tx`
        insert into public.admin_user_notes (profile_id, author_id, body)
        values (${user!.id}, ${user!.id}, 'A note')
      `;
      await tx`insert into public.discount_codes (edition_id, code, kind, value) values (${edition!.id}, 'RLS-TEST', 'percent', 50)`;
      await tx`
        insert into public.orders (edition_id, buyer_id, tier_id, status, amount_cents)
        values (${edition!.id}, ${user!.id}, ${tier!.id}, 'pending', 5000)
      `;
      await tx`insert into public.guest_registrations (edition_id, first_name, last_name) values (${edition!.id}, 'Ada', 'Lovelace')`;
      await tx`
        insert into public.registration_fields (edition_id, key, kind, label)
        values (${edition!.id}, 'city', 'short', 'City')
      `;
      await tx`
        insert into public.faq_entries (question, answer, published)
        values ('When is Limicon?', 'In March.', true)
      `;

      const [post] = await tx<{ id: string }[]>`
        insert into public.update_posts (author_id, title, body)
        values (${user!.id}, 'News', '{"type":"doc","content":[]}')
        returning id
      `;
      await tx`insert into public.update_post_likes (post_id, profile_id) values (${post!.id}, ${user!.id})`;
      const [comment] = await tx<{ id: string }[]>`
        insert into public.update_comments (post_id, author_id, body) values (${post!.id}, ${user!.id}, 'Hi')
        returning id
      `;
      await tx`
        insert into public.update_comment_edits (comment_id, previous_body, new_body)
        values (${comment!.id}, 'Hello', 'Hi')
      `;
      await tx`insert into public.update_comment_likes (comment_id, profile_id) values (${comment!.id}, ${user!.id})`;
      await tx`insert into public.update_last_seen (profile_id) values (${user!.id})`;
      await tx`
        insert into public.admin_role_removals (profile_id, role_key, role_name, removed_by, reason)
        values (${user!.id}, 'bookkeeper', 'Bookkeeper', ${user!.id}, 'Left the team')
      `;
      await tx`insert into public.profile_links (profile_id, platform, value, position) values (${user!.id}, 'website', 'example.org', 0)`;
      await tx`insert into public.profile_keywords (profile_id, kind, keyword, key, position) values (${user!.id}, 'skill', 'Maths', 'maths', 0)`;
      await tx`insert into public.profile_projects (profile_id, keywords, position) values (${user!.id}, 'engine', 0)`;
      const [communityPost] = await tx<{ id: string }[]>`
        insert into public.community_posts (author_id, body) values (${user!.id}, 'Hello') returning id
      `;
      await tx`insert into public.community_post_likes (post_id, profile_id) values (${communityPost!.id}, ${user!.id})`;
      const [communityComment] = await tx<{ id: string }[]>`
        insert into public.community_comments (post_id, author_id, body) values (${communityPost!.id}, ${user!.id}, 'Hi') returning id
      `;
      await tx`insert into public.community_comment_likes (comment_id, profile_id) values (${communityComment!.id}, ${user!.id})`;
      await tx`insert into public.community_comment_versions (comment_id, body, written_at) values (${communityComment!.id}, 'Hello', now())`;
      await tx`
        insert into public.community_reports (kind, comment_id, body, written_at, subject_name, reporter_name)
        values ('comment', ${communityComment!.id}, 'Hi', now(), 'Ada', 'Grace')
      `;
      await tx`
        insert into public.incident_reports (
          reporter_name, contact_by, occurred_on, occurred_zone, place, types, affected, affected_roles, others_roles,
          description, resolution_attempted, resolved, preferences
        )
        values ('Grace', 'email', '2026-01-01', 'UTC', 'session', '{conflict}', 'me', '{host}', '{unsure}', 'Hi', 'no', 'no', '{unsure}')
      `;
      await tx`insert into public.notifications (recipient_id, actor_id, kind, post_id) values (${user!.id}, ${user!.id}, 'mention', ${communityPost!.id})`;
      await tx`insert into public.host_feedback (session_id, profile_id, experience, had_tensions) values (${session!.id}, ${user!.id}, '{energizing}', false)`;
      await tx`insert into public.session_harvests (session_id, profile_id, one_word) values (${session!.id}, ${user!.id}, 'Alive')`;
      await tx`insert into public.session_content (session_id, profile_id, recording_link) values (${session!.id}, ${user!.id}, 'https://zoom.us/rec/x')`;
      await tx`insert into public.stitchfest_events (edition_id) values (${edition!.id})`;
      await tx`insert into public.stitchfest_applications (edition_id, profile_id, title, description, looking_for) values (${edition!.id}, ${user!.id}, 'Quilt', 'A quilt', '{funding}')`;
      await tx`insert into public.content_progress (profile_id, content_key, position_seconds) values (${user!.id}, 'content/3f2a0000-0000-4000-8000-000000000001.mp4', 1)`;
      await tx`insert into public.session_attendance (session_id, profile_id) values (${session!.id}, ${user!.id})`;
      await tx`insert into public.session_series (id, repeat) values (gen_random_uuid(), 'weekly')`;
      await tx`insert into public.contacts (email, source) values ('rls-list@example.org', 'signup')`;
      await tx`insert into public.profile_matching (profile_id, source_hash, embedding) values (${user!.id}, 'hash', array_fill(0.1, array[1024])::extensions.vector)`;
      await tx`insert into public.member_match_results (profile_id, day, source_hash, result) values (${user!.id}, current_date, 'hash', '{}')`;
      await tx`insert into public.liminal_handoffs (code_hash, state_hash, profile_id, expires_at) values ('code', 'state', ${user!.id}, now())`;
      await tx`insert into public.feedback_drafts (kind, session_id, profile_id, answers) values ('harvest', ${session!.id}, ${user!.id}, '{}')`;
      await tx`insert into public.calendar_events (session_id, calendar, profile_id, email, content_hash) values (${session!.id}, 'invites', ${user!.id}, 'rls-test@example.org', 'hash')`;
      await tx`insert into public.comp_invitations (email, edition_id) values ('rls-comp@example.org', ${edition!.id})`;
      await tx`insert into public.member_forms (id, texts) values ('harvest', '{"takeaway": "What stays with you?"}') on conflict (id) do nothing`;
      const [customForm] = await tx<{ id: string }[]>`insert into public.custom_forms (slug, title) values ('rls-test-form', 'RLS test form') returning id`;
      await tx`insert into public.custom_form_responses (form_id, profile_id) values (${customForm!.id}, ${user!.id})`;
      await tx`insert into public.co_creation_submissions (edition_id, profile_id, body) values (${edition!.id}, ${user!.id}, 'An idea')`;
      await tx`insert into public.site_page_drafts (page_id, draft) select id, '{}' from public.site_pages where slug = 'home'`;
      const [thread] = await tx<{ id: string }[]>`
        insert into public.inbox_threads (subject, correspondent_email) values ('Hello', 'rls-inbox@example.org') returning id
      `;
      await tx`insert into public.inbox_messages (thread_id, direction, from_email, to_email, body) values (${thread!.id}, 'in', 'rls-inbox@example.org', 'team@limicon.org', 'Hi')`;
      await tx`insert into public.inbox_stars (thread_id, profile_id) values (${thread!.id}, ${user!.id})`;
      await tx`insert into public.inbox_topic_watchers (topic, profile_id) values ('tech', ${user!.id})`;
      await tx`insert into public.inbox_signatures (profile_id, body) values (${user!.id}, 'Ada')`;
      await tx`insert into public.inbox_drafts (profile_id) values (${user!.id})`;
      await tx`insert into public.inbox_forwards (thread_id, forwarded_by, to_email) values (${thread!.id}, ${user!.id}, 'rls-fwd@example.org')`;
      // inbox_groups has the two teams.
      await tx`insert into public.inbox_group_people (group_id, email) select id, 'rls-group@example.org' from public.inbox_groups limit 1`;
      const [task] = await tx<{ id: string }[]>`
        insert into public.admin_tasks (title, thread_id, created_by) values ('Answer Hello', ${thread!.id}, ${user!.id}) returning id
      `;
      await tx`insert into public.admin_task_people (task_id, profile_id) values (${task!.id}, ${user!.id})`;
      const [taskComment] = await tx<{ id: string }[]>`
        insert into public.admin_task_comments (task_id, author_id, body) values (${task!.id}, ${user!.id}, 'On it') returning id
      `;
      await tx`insert into public.admin_task_comment_tags (comment_id, profile_id) values (${taskComment!.id}, ${user!.id})`;
      await tx`insert into public.admin_task_reads (profile_id, task_id, seen_at) values (${user!.id}, ${task!.id}, now())`;
      // campaign_templates has its starting Newsletter template.
      const [campaign] = await tx<{ id: string }[]>`
        insert into public.email_campaigns (audience, audience_label, subject, body) values ('team', 'Team', 'Hi', '{}') returning id
      `;
      const [send] = await tx<{ id: number }[]>`
        insert into public.email_sends (message_id, campaign_id, email) values ('rls-msg', ${campaign!.id}, 'rls-send@example.org') returning id
      `;
      await tx`insert into public.email_events (send_id, kind, at) values (${send!.id}, 'open', now())`;
      await tx`insert into public.email_unsubscribes (email, reason) values ('rls-unsub@example.org', 'unsubscribe')`;
      await tx`insert into public.email_automation_texts (id, subject, body) values ('ticket_confirmation', 'Hi', '{}') on conflict (id) do nothing`;
      await tx`insert into public.admin_email_settings (profile_id, time_zone) values (${user!.id}, 'UTC')`;
      await tx`insert into public.admin_badge_choices (profile_id, badge, shown) values (${user!.id}, 'users', true)`;
      await tx`insert into public.admin_badge_seen (profile_id, page) values (${user!.id}, 'users')`;
      await tx`insert into public.list_sorts (profile_id, list, sort) values (${user!.id}, 'members', 'joined')`;
      await tx`insert into public.members_page_looks (profile_id) values (${user!.id})`;
      await tx`insert into public.limited_attempts (kind, address_hash) values ('contact', 'hash')`;
      const [talk] = await tx<{ id: string }[]>`insert into public.discussion_posts (author_id, body) values (${user!.id}, 'Hi') returning id`;
      const [talkComment] = await tx<{ id: string }[]>`
        insert into public.discussion_comments (post_id, author_id, body) values (${talk!.id}, ${user!.id}, 'Hi') returning id
      `;
      await tx`insert into public.discussion_post_likes (post_id, profile_id) values (${talk!.id}, ${user!.id})`;
      await tx`insert into public.discussion_comment_likes (comment_id, profile_id) values (${talkComment!.id}, ${user!.id})`;
      await tx`insert into public.discussion_reads (profile_id, post_id) values (${user!.id}, ${talk!.id})`;
      const [device] = await tx<{ id: string }[]>`
        insert into public.phone_alert_devices (profile_id, session_id, endpoint, p256dh, auth)
        values (${user!.id}, gen_random_uuid(), 'https://push.test/rls', 'key', 'auth') returning id
      `;
      await tx`insert into public.phone_alerts (device_id, post_id, alert, dedupe) values (${device!.id}, ${talk!.id}, 'discussion_any', 'rls')`;
      const [meeting] = await tx<{ id: string }[]>`
        insert into public.admin_events (title, starts_at, ends_at, time_zone) values ('Meeting', now(), now() + interval '1 hour', 'UTC') returning id
      `;
      await tx`insert into public.admin_event_guests (event_id, profile_id) values (${meeting!.id}, ${user!.id})`;
      await tx`insert into public.admin_event_sync (event_id) values (${meeting!.id})`;
      await tx`insert into public.admin_event_sent (event_id, content_hash, guests, ends_at) values (${meeting!.id}, 'hash', '', now())`;
      await tx`insert into public.admin_google_series (google_id) values ('rls-test')`;
      await tx`insert into public.app_calendars (key, calendar_id) values ('rls-test', 'calendar')`;
      await tx`insert into public.admin_schedule_shows (profile_id) values (${user!.id})`;
      await tx`insert into public.personal_calendars (profile_id, token_sealed) values (${user!.id}, 'sealed')`;
      await tx`insert into public.analytics_events (edition_id, profile_id, signed_in, name) values (${edition!.id}, ${user!.id}, true, 'page_viewed')`;
      await tx`insert into public.analytics_totals (edition_id, period, starts_on, name, events, people) values (${edition!.id}, 'day', '2107-01-01', 'page_viewed', 1, 1)`;
      // email_outbox fills itself: the notification above queued its email.
      // change_log fills itself: the triggers logged the rows above.

      const [other] = await tx<{ id: string }[]>`
        insert into auth.users (id, email, aud, role, email_confirmed_at) values (gen_random_uuid(), 'rls-other@example.org', 'authenticated', 'authenticated', now()) returning id
      `;
      const [chat] = await tx<{ id: string }[]>`
        insert into public.chats (member_a, member_b)
        values (least(${user!.id}::uuid, ${other!.id}::uuid), greatest(${user!.id}::uuid, ${other!.id}::uuid)) returning id
      `;
      const [chatMessage] = await tx<{ id: string }[]>`
        insert into public.chat_messages (chat_id, sender_id, body) values (${chat!.id}, ${user!.id}, 'Hi') returning id
      `;
      await tx`insert into public.chat_message_reactions (message_id, profile_id, reaction) values (${chatMessage!.id}, ${user!.id}, '👍')`;
      const [group] = await tx<{ id: string }[]>`insert into public.chats (name) values ('Gardeners') returning id`;
      await tx`
        insert into public.chat_group_members (chat_id, profile_id, joined_after_id, read_id) values (${group!.id}, ${user!.id}, 0, 0)
      `;

      const tables = await tx<{ tablename: string }[]>`
        select tablename from pg_tables where schemaname = 'public'
      `;
      // An empty table would pass the check below without proving anything.
      for (const { tablename } of tables) {
        const seeded = await tx.unsafe(`select 1 from public.${tablename} limit 1`);
        expect(seeded, `seed a row in ${tablename} above`).toHaveLength(1);
      }
      for (const role of ["anon", "authenticated"]) {
        for (const { tablename } of tables) {
          // A savepoint keeps a permission error from aborting the whole transaction; a
          // refused read counts as no rows.
          const rows = await tx
            .savepoint(async (sp) => {
              await sp.unsafe(`set local role ${role}`);
              return sp.unsafe(`select 1 from public.${tablename}`);
            })
            .catch(() => []);
          await tx.unsafe("reset role");
          expect(rows, `${role} reading ${tablename}`).toHaveLength(0);
        }
      }
    });
    // Several hundred round trips, one set per table, so it outgrows the default 5 seconds.
  }, 30_000);
});

describe("new accounts", () => {
  test("get a profile, named from their Google details when present", async () => {
    await inRolledBackTransaction(async (tx) => {
      const metadata = { given_name: "Ada", family_name: "Lovelace" };
      const [user] = await tx<{ id: string }[]>`
        insert into auth.users (id, email, aud, role, email_confirmed_at, raw_user_meta_data)
        values (gen_random_uuid(), 'new-member@example.org', 'authenticated', 'authenticated', now(),
                ${tx.json(metadata)})
        returning id
      `;
      const [profile] = await tx`
        select first_name, last_name from public.profiles where id = ${user!.id}
      `;
      expect(profile).toEqual({ first_name: "Ada", last_name: "Lovelace" });
    });
  });

  test("get the admin role they were invited to, whatever the email's case", async () => {
    await inRolledBackTransaction(async (tx) => {
      await tx`
        insert into public.admin_invitations (email, permission) values ('invited-admin@example.org', 'full')
      `;
      const [user] = await tx<{ id: string }[]>`
        insert into auth.users (id, email, aud, role, email_confirmed_at)
        values (gen_random_uuid(), 'Invited-Admin@Example.org', 'authenticated', 'authenticated', now())
        returning id
      `;

      const granted = await tx`
        select permission from public.admin_permissions where profile_id = ${user!.id} order by permission
      `;
      expect(granted.map((row) => row.permission)).toEqual(["full"]);
      const left = await tx`select 1 from public.admin_invitations where email = 'invited-admin@example.org'`;
      expect(left, "invitations are used up").toHaveLength(0);
    });
  });

  test("get what they were invited to only once their address is confirmed", async () => {
    await inRolledBackTransaction(async (tx) => {
      const [edition] = await tx<{ id: string }[]>`select id from public.editions order by year desc limit 1`;
      const email = "started-by-anyone@example.org";
      await tx`insert into public.admin_invitations (email, permission) values (${email}, 'full')`;
      await tx`insert into public.comp_invitations (email, edition_id) values (${email}, ${edition!.id})`;
      const [user] = await tx<{ id: string }[]>`
        insert into auth.users (id, email, aud, role) values (gen_random_uuid(), ${email}, 'authenticated', 'authenticated') returning id
      `;
      const held = async () => {
        const [row] = await tx`
          select (select count(*)::int from public.admin_permissions where profile_id = ${user!.id}) as roles,
                 (select count(*)::int from public.tickets where profile_id = ${user!.id}) as tickets,
                 (select count(*)::int from public.admin_invitations where email = ${email}) + (select count(*)::int from public.comp_invitations where email = ${email}) as waiting
        `;
        return row;
      };
      expect(await held()).toEqual({ roles: 0, tickets: 0, waiting: 2 });
      await tx`update auth.users set email_confirmed_at = now() where id = ${user!.id}`;
      expect(await held()).toEqual({ roles: 1, tickets: 1, waiting: 0 });
      // Confirming again, as each later sign-in may, gives nothing twice.
      await tx`update auth.users set email_confirmed_at = now() where id = ${user!.id}`;
      expect(await held()).toEqual({ roles: 1, tickets: 1, waiting: 0 });
    });
  });

  test("get no admin permissions without an invitation", async () => {
    await inRolledBackTransaction(async (tx) => {
      await tx`
        insert into public.admin_invitations (email, permission) values ('someone-else@example.org', 'full')
      `;
      const [user] = await tx<{ id: string }[]>`
        insert into auth.users (id, email, aud, role, email_confirmed_at)
        values (gen_random_uuid(), 'not-invited@example.org', 'authenticated', 'authenticated', now())
        returning id
      `;

      const granted = await tx`select 1 from public.admin_permissions where profile_id = ${user!.id}`;
      expect(granted).toHaveLength(0);
    });
  });
});
