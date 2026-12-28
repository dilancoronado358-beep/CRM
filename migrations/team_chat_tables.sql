-- ============================================================================
-- TABLAS DEDICADAS PARA CHAT DE EQUIPO (1 a 1 y Grupos) - ENSING CRM
-- Ejecuta este script en Supabase -> SQL Editor
-- ============================================================================

-- 1. Salas y Grupos de Chat
CREATE TABLE IF NOT EXISTS public.team_chat_rooms (
  id TEXT PRIMARY KEY,
  org_id UUID NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'group', -- 'direct' | 'group'
  es_general BOOLEAN NOT NULL DEFAULT false,
  nombre TEXT NOT NULL DEFAULT 'Grupo',
  descripcion TEXT DEFAULT '',
  icono TEXT DEFAULT '💬',
  color TEXT DEFAULT '#111111',
  miembros JSONB NOT NULL DEFAULT '[]'::jsonb,
  admins JSONB NOT NULL DEFAULT '[]'::jsonb,
  peer_meta JSONB DEFAULT '{}'::jsonb,
  creado_por TEXT,
  creado_por_nombre TEXT,
  ultimo_mensaje TEXT DEFAULT '',
  ultimo_mensaje_por TEXT DEFAULT '',
  ultima_actividad TIMESTAMPTZ DEFAULT now(),
  creado TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_team_chat_rooms_org_act
  ON public.team_chat_rooms (org_id, ultima_actividad DESC);

-- 2. Mensajes del Chat de Equipo
CREATE TABLE IF NOT EXISTS public.team_chat_messages (
  id TEXT PRIMARY KEY,
  org_id UUID NOT NULL,
  room_id TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  sender_name TEXT NOT NULL DEFAULT 'Usuario',
  sender_avatar TEXT DEFAULT '?',
  sender_pic TEXT,
  sender_role TEXT DEFAULT 'ventas',
  texto TEXT DEFAULT '',
  reply_to JSONB,
  adjunto JSONB,
  deal_ref JSONB,
  reacciones JSONB NOT NULL DEFAULT '{}'::jsonb,
  editado BOOLEAN NOT NULL DEFAULT false,
  eliminado BOOLEAN NOT NULL DEFAULT false,
  creado TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_team_chat_messages_org_room_time
  ON public.team_chat_messages (org_id, room_id, creado DESC);

CREATE INDEX IF NOT EXISTS idx_team_chat_messages_room
  ON public.team_chat_messages (room_id);

-- 3. Desactivar RLS (el aislamiento por org_id lo gestiona el CRM multi-tenant)
ALTER TABLE public.team_chat_rooms DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_chat_messages DISABLE ROW LEVEL SECURITY;

-- 4. Habilitar Supabase Realtime para mensajes y grupos en vivo
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'team_chat_rooms'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.team_chat_rooms;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'team_chat_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.team_chat_messages;
  END IF;
END $$;

-- 5. Migrar automáticamente cualquier sala o mensaje creado previamente en landing_pages
INSERT INTO public.team_chat_rooms (
  id, org_id, tipo, es_general, nombre, descripcion, icono, color,
  miembros, admins, peer_meta, creado_por, creado_por_nombre,
  ultimo_mensaje, ultimo_mensaje_por, ultima_actividad, creado
)
SELECT
  lp.id,
  COALESCE(NULLIF(lp.org_id::text, ''), NULLIF(lp.config->>'__org_id', ''), '00000000-0000-0000-0000-000000000001')::uuid,
  COALESCE(lp.config->>'tipo', 'group'),
  COALESCE((lp.config->>'es_general')::boolean, false),
  COALESCE(lp.config->>'nombre', lp.nombre, 'Grupo'),
  COALESCE(lp.config->>'descripcion', ''),
  COALESCE(lp.config->>'icono', '💬'),
  COALESCE(lp.config->>'color', '#111111'),
  COALESCE(lp.config->'miembros', '[]'::jsonb),
  COALESCE(lp.config->'admins', '[]'::jsonb),
  COALESCE(lp.config->'peer_meta', '{}'::jsonb),
  lp.config->>'creado_por',
  lp.config->>'creado_por_nombre',
  COALESCE(lp.config->>'ultimo_mensaje', ''),
  COALESCE(lp.config->>'ultimo_mensaje_por', ''),
  COALESCE((lp.config->>'ultima_actividad')::timestamptz, lp.creado, now()),
  COALESCE((lp.config->>'creado')::timestamptz, lp.creado, now())
FROM public.landing_pages lp
WHERE lp.config->>'__type' = 'team_room'
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.team_chat_messages (
  id, org_id, room_id, sender_id, sender_name, sender_avatar, sender_pic, sender_role,
  texto, reply_to, adjunto, deal_ref, reacciones, editado, eliminado, creado
)
SELECT
  lp.id,
  COALESCE(NULLIF(lp.org_id::text, ''), NULLIF(lp.config->>'__org_id', ''), '00000000-0000-0000-0000-000000000001')::uuid,
  COALESCE(lp.config->>'room_id', lp.contenido->>'room_id', ''),
  COALESCE(lp.config->>'sender_id', ''),
  COALESCE(lp.config->>'sender_name', lp.nombre, 'Usuario'),
  COALESCE(lp.config->>'sender_avatar', '?'),
  lp.config->>'sender_pic',
  COALESCE(lp.config->>'sender_role', 'ventas'),
  COALESCE(lp.config->>'texto', lp.contenido->>'texto', ''),
  lp.config->'reply_to',
  lp.config->'adjunto',
  lp.config->'deal_ref',
  COALESCE(lp.config->'reacciones', '{}'::jsonb),
  COALESCE((lp.config->>'editado')::boolean, false),
  COALESCE((lp.config->>'eliminado')::boolean, false),
  COALESCE((lp.config->>'creado')::timestamptz, lp.creado, now())
FROM public.landing_pages lp
WHERE lp.config->>'__type' = 'team_msg'
ON CONFLICT (id) DO NOTHING;

-- 6. Limpiar filas migradas de landing_pages
DELETE FROM public.landing_pages WHERE config->>'__type' IN ('team_room', 'team_msg');
