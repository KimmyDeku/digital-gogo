-- Digital Gogo: the exact browser action held for the user's approval, so it can be carried out once approved.
-- Shape: {"kind":"click","target":"<selector or label the agent gave>","label":"<what the page showed>","url":"<origin+path when held>"}
-- The resume flow re-checks the page and label before acting, so a stale or edited value fails closed.
alter table public.browser_sessions add column pending_action jsonb;
