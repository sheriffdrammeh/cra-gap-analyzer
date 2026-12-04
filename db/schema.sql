-- One row per essential requirement in CRA Annex I.
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS requirements (
  id         text PRIMARY KEY,          -- e.g. 'I-2-e', 'II-1'
  part       text NOT NULL,             -- 'I' or 'II'
  point      text NOT NULL,             -- e.g. '2'
  letter     text,                      -- e.g. 'e', NULL if none
  citation   text NOT NULL UNIQUE,      -- e.g. 'Annex I, Part I (2)(e)'
  body       text NOT NULL,             -- the requirement text, verbatim
  source     text NOT NULL,             -- 'Regulation (EU) 2024/2847'
  embedding  vector(384)                -- filled in the next step
);
