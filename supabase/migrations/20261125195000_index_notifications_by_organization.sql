create index if not exists notifications_organization_created_idx on public.notifications(organization_id, created_at desc);
