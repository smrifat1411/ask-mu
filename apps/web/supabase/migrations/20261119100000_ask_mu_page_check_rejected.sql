-- The daily page check skips rejected rows: chat never answers with them, so the page of a
-- teacher who left (a 404) stops failing the run once a reviewer rejects that row
grant select (rejected_at) on public.content to ask_mu_collector;
