-- Formatted team inbox email (docs/feature-admin-console.md → The team inbox). An email or draft
-- written in the app keeps its formatting as a TipTap document, as JSON, beside `body`, which
-- keeps its words for search, quoting and the email's plain-text part. Email that arrives, and
-- anything written before formatting, has no document and shows as plain text.
alter table public.inbox_messages add column body_rich jsonb;
alter table public.inbox_drafts add column body_rich jsonb;
