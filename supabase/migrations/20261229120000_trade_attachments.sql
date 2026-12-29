-- D-051 : pièces jointes d'un trade (PDF, CSV, texte, Word, Excel).
-- 1. Une colonne jsonb sur `trades` : [{ path, name, size, type }]. Les
--    fichiers eux-mêmes vivent dans le bucket privé `trade-screenshots`
--    (déjà protégé par les politiques « own screenshots »), sous
--    `<user_id>/files/…`.
alter table public.trades
  add column if not exists attachments jsonb not null default '[]'::jsonb;

-- 2. Le bucket accepte aussi les documents, jusqu'à 20 Mo par fichier.
update storage.buckets
set
  allowed_mime_types = array[
    'image/png',
    'image/jpeg',
    'image/webp',
    'application/pdf',
    'text/plain',
    'text/csv',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ],
  file_size_limit = 20 * 1024 * 1024
where id = 'trade-screenshots';
