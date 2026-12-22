-- LETA: when a document was last revised.
--
-- A policy usually prints both the date it took effect and the date it was last revised. Both, with the title and
-- version, are read from the document after it's uploaded, and an admin can correct them.

alter table public.standards_documents
  add column revised_on date;
