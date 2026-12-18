-- 005_cover_seed.sql: a random number that picks the style of the "Auto" cover.
--
-- Auto covers are generated gradients; there are several styles and the Host's
-- tap on "Auto" rolls a new one. The number is kept with the room so the cover
-- that is made later (when the playlist is created) looks like the preview.
-- NULL = an old room or a template cover.
ALTER TABLE rooms ADD COLUMN cover_seed INTEGER;
