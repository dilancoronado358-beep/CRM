-- ============================================================================
-- MIGRACIÓN MULTI-TENANT: Agregar columna nativa `org_id` a todas las tablas
-- Ejecutar en Supabase -> SQL Editor (idempotente, seguro de re-ejecutar).
-- Todos los registros previos existentes quedan asignados a la organización
-- principal (Ensing: 00000000-0000-0000-0000-000000000001).
-- ============================================================================

DO $$
DECLARE
  tbl TEXT;
  tablas TEXT[] := ARRAY[
    'pipelines',
    'contactos',
    'deals',
    'empresas',
    'tareas',
    'productos',
    'facturas',
    'actividades',
    'notas',
    'plantillasemail',
    'campos_personalizados',
    'whatsapp_automations',
    'finanzas_comisiones',
    'notificaciones',
    'auditoria',
    'landing_pages',
    'documentos'
  ];
BEGIN
  FOREACH tbl IN ARRAY tablas LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = tbl
    ) THEN
      EXECUTE format(
        'ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS org_id TEXT DEFAULT ''00000000-0000-0000-0000-000000000001''',
        tbl
      );
      EXECUTE format(
        'UPDATE public.%I SET org_id = ''00000000-0000-0000-0000-000000000001'' WHERE org_id IS NULL',
        tbl
      );
      EXECUTE format(
        'CREATE INDEX IF NOT EXISTS %I ON public.%I (org_id)',
        'idx_' || tbl || '_org_id',
        tbl
      );
    END IF;
  END LOOP;
END $$;

-- Recargar caché del esquema de PostgREST
NOTIFY pgrst, 'reload schema';
