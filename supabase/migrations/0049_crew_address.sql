-- Crew profile: home / residential address (free text, multi-line).
alter table crew_profiles add column if not exists address text;
