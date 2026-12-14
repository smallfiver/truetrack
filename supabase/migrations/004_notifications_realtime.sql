-- ─────────────────────────────────────────────────────────────────────────────
-- Migration 004: Habilita Supabase Realtime na tabela notifications
-- Isso permite que o frontend receba novos registros em tempo real via
-- supabase.channel().on('postgres_changes', ...) sem polling.
-- ─────────────────────────────────────────────────────────────────────────────

-- Habilita REPLICA IDENTITY FULL para que o Realtime inclua o valor completo
-- da linha nos eventos de INSERT/UPDATE/DELETE (necessário para filtros por user_id)
ALTER TABLE notifications REPLICA IDENTITY FULL;

-- Adiciona a tabela à publicação do Supabase Realtime
ALTER PUBLICATION supabase_realtime ADD TABLE notifications;
