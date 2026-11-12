/*
 * Ask MU: the chat-log purge is for the daily job only (Batch 11)
 * The kit's schema leaves service_role a default execute on new functions in public.
 * On the local Postgres 17.11 image that reached this function, and the database tests
 * caught it; they had passed on the image before. Say it here instead of trusting a
 * default: the web server's key must not be able to erase the logs.
 */
revoke execute on function public.ask_mu_purge_chat_logs () from public, anon, authenticated, service_role;
grant execute on function public.ask_mu_purge_chat_logs () to ask_mu_collector;
