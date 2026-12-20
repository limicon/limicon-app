-- The archive also covers what members write (docs/feature-admin-console.md → The archive), so the
-- Organizing Team keeps a record of what members delete or change, such as when tensions arise.
-- Live posts and answers are their own record, so most of these tables log only edits and deletes.

-- Edits: the text each one replaces. Deletes of Updates comments, Host Feedback, Harvests and
-- registration answers already log.
create trigger log_change_write after update on public.community_posts
  for each row execute function public.log_change();
create trigger log_change_write after update on public.community_comments
  for each row execute function public.log_change();
create trigger log_change_write after update on public.update_comments
  for each row execute function public.log_change();
create trigger log_change_write after update on public.host_feedback
  for each row execute function public.log_change('updated_at');
create trigger log_change_write after update on public.session_harvests
  for each row execute function public.log_change('updated_at');
create trigger log_change_write after update on public.registration_answers
  for each row execute function public.log_change('updated_at');

-- Deletes, with the likes and earlier versions that go with a post or comment.
create trigger log_change_delete before delete on public.community_posts
  for each row execute function public.log_change();
create trigger log_change_delete before delete on public.community_comments
  for each row execute function public.log_change();
create trigger log_change_delete before delete on public.community_post_likes
  for each row execute function public.log_change();
create trigger log_change_delete before delete on public.community_comment_versions
  for each row execute function public.log_change();
create trigger log_change_delete before delete on public.update_comment_edits
  for each row execute function public.log_change();

-- A profile's lists: saving a changed list deletes its rows and adds the new ones, so both are
-- logged to show the list before and after.
create trigger log_change_write after insert or update on public.profile_links
  for each row execute function public.log_change();
create trigger log_change_delete before delete on public.profile_links
  for each row execute function public.log_change();
create trigger log_change_write after insert or update on public.profile_keywords
  for each row execute function public.log_change();
create trigger log_change_delete before delete on public.profile_keywords
  for each row execute function public.log_change();
create trigger log_change_write after insert or update on public.profile_projects
  for each row execute function public.log_change();
create trigger log_change_delete before delete on public.profile_projects
  for each row execute function public.log_change();

-- Finds one item's history, such as a deleted post's earlier text.
create index change_log_row on public.change_log (table_name, row_id);
