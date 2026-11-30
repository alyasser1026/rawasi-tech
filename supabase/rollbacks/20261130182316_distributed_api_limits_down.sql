-- Roll back application code first. Keep transient counters; do not erase records.
BEGIN;
DROP FUNCTION IF EXISTS public.consume_api_rate_limit(text,text,integer,integer);
COMMIT;
