BEGIN;
CREATE TABLE IF NOT EXISTS rawasi_private.api_rate_windows (
 bucket text NOT NULL, subject_hash text NOT NULL,
 started_at timestamptz NOT NULL DEFAULT clock_timestamp(), hits integer NOT NULL DEFAULT 0,
 expires_at timestamptz NOT NULL, PRIMARY KEY(bucket,subject_hash)
);
CREATE INDEX IF NOT EXISTS api_rate_windows_expiry ON rawasi_private.api_rate_windows(expires_at);
ALTER TABLE rawasi_private.api_rate_windows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON rawasi_private.api_rate_windows FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.consume_api_rate_limit(p_bucket text,p_subject_hash text,p_limit integer,p_window_ms integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r rawasi_private.api_rate_windows; t timestamptz:=clock_timestamp();
BEGIN
 IF coalesce(auth.jwt()->>'role','')<>'service_role' THEN RAISE insufficient_privilege; END IF;
 IF p_bucket IS NULL OR length(p_bucket) NOT BETWEEN 1 AND 80 OR p_subject_hash !~ '^[a-f0-9]{64}$' OR p_subject_hash IS NULL OR p_limit NOT BETWEEN 1 AND 10000 OR p_limit IS NULL OR p_window_ms NOT BETWEEN 1000 AND 86400000 OR p_window_ms IS NULL THEN RAISE invalid_parameter_value; END IF;
 INSERT INTO rawasi_private.api_rate_windows(bucket,subject_hash,expires_at) VALUES(p_bucket,p_subject_hash,t+make_interval(secs=>p_window_ms/1000.0)) ON CONFLICT DO NOTHING;
 SELECT * INTO r FROM rawasi_private.api_rate_windows WHERE bucket=p_bucket AND subject_hash=p_subject_hash FOR UPDATE;
 t:=clock_timestamp();
 IF r.expires_at<=t THEN r.hits:=0; r.started_at:=t; r.expires_at:=t+make_interval(secs=>p_window_ms/1000.0); END IF;
 IF r.hits>=p_limit THEN RETURN jsonb_build_object('allowed',false,'remaining',0,'retryAfter',greatest(1,ceil(extract(epoch FROM r.expires_at-t))::integer)); END IF;
 UPDATE rawasi_private.api_rate_windows SET hits=r.hits+1,started_at=r.started_at,expires_at=r.expires_at WHERE bucket=p_bucket AND subject_hash=p_subject_hash;
 -- Expired anonymous telemetry counters are transient, not business records.
 IF random()<0.01 THEN DELETE FROM rawasi_private.api_rate_windows WHERE (bucket,subject_hash) IN (SELECT bucket,subject_hash FROM rawasi_private.api_rate_windows WHERE expires_at<t-interval '1 hour' LIMIT 1000 FOR UPDATE SKIP LOCKED); END IF;
 RETURN jsonb_build_object('allowed',true,'remaining',p_limit-r.hits-1,'retryAfter',0);
END $$;
REVOKE ALL ON FUNCTION public.consume_api_rate_limit(text,text,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.consume_api_rate_limit(text,text,integer,integer) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
