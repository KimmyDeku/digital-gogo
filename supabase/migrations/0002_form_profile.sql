-- Personal details Gogo may type into website forms (sign-up, bookings) while doing a task the user asked for.
-- Never passwords or card details. Protected by the existing user_preferences RLS policy.
alter table public.user_preferences add column if not exists form_profile jsonb not null default '{}';
