-- ============================================================================
-- PHI TECH — Marketing Department & Interactive Media Production Studio
-- جداول قسم التسويق، الحملات، مكتبة الهوية (C/P/E/V)، مشاريع الفيديو، المشاهد،
-- وسائط ستوريدج تيليجرام (marketing_media_files)، وسجل عمليات التوليد (T08).
-- RLS مفعّل بدون أي صلاحيات عامة (الوصول عبر APIs محمية بـ website_admin_state فقط).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.marketing_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL DEFAULT '',
  name text NOT NULL,
  objective text NOT NULL DEFAULT '',
  target_audience text NOT NULL DEFAULT '',
  platforms text[] NOT NULL DEFAULT ARRAY['Instagram Reels', 'TikTok']::text[],
  utm_source text NOT NULL DEFAULT 'meta',
  utm_medium text NOT NULL DEFAULT 'paid_social',
  utm_campaign text NOT NULL DEFAULT '',
  landing_url text NOT NULL DEFAULT 'https://www.phi-tech.org/store',
  planned_budget numeric(14,2) NOT NULL DEFAULT 0,
  actual_spend numeric(14,2) NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'SAR',
  start_date date,
  end_date date,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'active', 'paused', 'completed', 'archived')),
  claims_verified boolean NOT NULL DEFAULT false,
  claims_notes text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mkt_campaigns_status_created
  ON public.marketing_campaigns (status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.marketing_identity_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_code text NOT NULL,
  kind text NOT NULL
    CHECK (kind IN ('character', 'product', 'environment', 'voice')),
  name text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  description text NOT NULL DEFAULT '',
  fixed_traits text NOT NULL DEFAULT '',
  allowed_changes text NOT NULL DEFAULT '',
  media_id text,
  media_url text NOT NULL DEFAULT '',
  external_url text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mkt_identity_kind_code
  ON public.marketing_identity_assets (kind, asset_code);

CREATE TABLE IF NOT EXISTS public.marketing_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.marketing_campaigns(id) ON DELETE CASCADE,
  code text NOT NULL DEFAULT '',
  title text NOT NULL,
  goal text NOT NULL DEFAULT '',
  source_path text NOT NULL DEFAULT 'A01'
    CHECK (source_path IN ('A01', 'A02', 'A03', 'A04')),
  output_types text[] NOT NULL DEFAULT ARRAY['B01', 'B03']::text[],
  active_skills text[] NOT NULL DEFAULT ARRAY['S01', 'S02', 'S03', 'S04', 'S05', 'S06', 'S08', 'S14', 'S16', 'S19', 'S20']::text[],
  target_platforms text[] NOT NULL DEFAULT ARRAY['Instagram Reels', 'TikTok']::text[],
  aspect_ratio text NOT NULL DEFAULT '9:16',
  resolution text NOT NULL DEFAULT '1080x1920',
  fps integer NOT NULL DEFAULT 24,
  duration_sec integer NOT NULL DEFAULT 30,
  dialect text NOT NULL DEFAULT 'عامية مصرية احترافية',
  has_voiceover boolean NOT NULL DEFAULT true,
  has_music boolean NOT NULL DEFAULT true,
  image_platform text NOT NULL DEFAULT 'gemini_image',
  video_platform text NOT NULL DEFAULT 'veo_3',
  script_text text NOT NULL DEFAULT '',
  voiceover_text text NOT NULL DEFAULT '',
  captions_srt text NOT NULL DEFAULT '',
  gates_state jsonb NOT NULL DEFAULT '{}'::jsonb,
  acceptance_checklist jsonb NOT NULL DEFAULT '{}'::jsonb,
  episode_log jsonb NOT NULL DEFAULT '{}'::jsonb,
  master_video_url text NOT NULL DEFAULT '',
  external_archive_url text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'planning'
    CHECK (status IN ('planning', 'scripting', 'keyframes', 'generating', 'editing', 'qc', 'ready', 'published')),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mkt_projects_campaign
  ON public.marketing_projects (campaign_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.marketing_scenes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.marketing_projects(id) ON DELETE CASCADE,
  sort_order integer NOT NULL DEFAULT 1,
  scene_code text NOT NULL DEFAULT 'SC01_SH01',
  title text NOT NULL,
  goal text NOT NULL DEFAULT '',
  duration_sec numeric(6,2) NOT NULL DEFAULT 6,
  identity_refs text[] NOT NULL DEFAULT ARRAY[]::text[],
  start_state text NOT NULL DEFAULT '',
  end_state text NOT NULL DEFAULT '',
  action_craft text NOT NULL DEFAULT '',
  camera_motion text NOT NULL DEFAULT '',
  timing_splits jsonb NOT NULL DEFAULT '[]'::jsonb,
  vfx_arabic_text text NOT NULL DEFAULT '',
  audio_notes text NOT NULL DEFAULT '',
  keep_constants text NOT NULL DEFAULT '',
  acceptance_criteria text NOT NULL DEFAULT '',
  image_platform text NOT NULL DEFAULT '',
  video_platform text NOT NULL DEFAULT '',
  prompt_base_image text NOT NULL DEFAULT '',
  prompt_start_end text NOT NULL DEFAULT '',
  prompt_motion text NOT NULL DEFAULT '',
  base_image_url text NOT NULL DEFAULT '',
  start_keyframe_url text NOT NULL DEFAULT '',
  start_version integer NOT NULL DEFAULT 0,
  end_keyframe_url text NOT NULL DEFAULT '',
  end_based_on_start_version integer NOT NULL DEFAULT 0,
  end_guide_url text NOT NULL DEFAULT '',
  video_clip_url text NOT NULL DEFAULT '',
  voiceover_url text NOT NULL DEFAULT '',
  external_video_url text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'prompts_ready', 'base_ready', 'start_ready', 'end_ready', 'video_ready', 'approved')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mkt_scenes_project_order
  ON public.marketing_scenes (project_id, sort_order ASC, created_at ASC);

CREATE TABLE IF NOT EXISTS public.marketing_media_files (
  id text PRIMARY KEY,
  campaign_id uuid REFERENCES public.marketing_campaigns(id) ON DELETE SET NULL,
  project_id uuid REFERENCES public.marketing_projects(id) ON DELETE SET NULL,
  scene_id uuid REFERENCES public.marketing_scenes(id) ON DELETE SET NULL,
  identity_asset_id uuid REFERENCES public.marketing_identity_assets(id) ON DELETE SET NULL,
  asset_role text NOT NULL DEFAULT 'general',
  telegram_file_id text NOT NULL,
  telegram_message_id bigint,
  telegram_chat_id text NOT NULL DEFAULT '',
  file_name text NOT NULL DEFAULT '',
  mime_type text NOT NULL DEFAULT 'application/octet-stream',
  file_size bigint NOT NULL DEFAULT 0,
  sha256 text NOT NULL DEFAULT '',
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mkt_media_links
  ON public.marketing_media_files (campaign_id, project_id, scene_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.marketing_generation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid REFERENCES public.marketing_projects(id) ON DELETE CASCADE,
  scene_id uuid REFERENCES public.marketing_scenes(id) ON DELETE CASCADE,
  run_kind text NOT NULL
    CHECK (run_kind IN ('script', 'prompts', 'image', 'voiceover', 'video')),
  provider text NOT NULL DEFAULT '',
  model text NOT NULL DEFAULT '',
  prompt_text text NOT NULL DEFAULT '',
  input_refs jsonb NOT NULL DEFAULT '{}'::jsonb,
  output_media_id text,
  output_url text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'succeeded'
    CHECK (status IN ('queued', 'succeeded', 'failed', 'manual_prompt')),
  estimated_cost numeric(10,4) NOT NULL DEFAULT 0,
  error_message text NOT NULL DEFAULT '',
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mkt_runs_project_created
  ON public.marketing_generation_runs (project_id, created_at DESC);

ALTER TABLE public.marketing_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_identity_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_scenes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_media_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_generation_runs ENABLE ROW LEVEL SECURITY;
