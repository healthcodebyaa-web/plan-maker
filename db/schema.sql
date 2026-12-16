-- Bowl web · esquema de Neon Postgres. Se aplica una vez con `npm run db:migrate`
-- (o pegándolo en el editor SQL de Neon). Es idempotente.

CREATE TABLE IF NOT EXISTS menu (
  revision     integer PRIMARY KEY,
  published_at timestamptz NOT NULL,
  body         jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id                text PRIMARY KEY,                 -- HC-XXXXXX
  client_request_id uuid NOT NULL UNIQUE,
  created_at        timestamptz NOT NULL DEFAULT now(),
  created_by        text NOT NULL,
  menu_revision     integer NOT NULL REFERENCES menu(revision),
  status            text NOT NULL CHECK (status IN ('pending', 'received', 'ingested', 'discarded', 'withdrawn')),
  status_at         timestamptz NOT NULL DEFAULT now(),
  program_id        text,
  reason            text,
  person            jsonb,                            -- se vacía 7 días después de cerrar la orden
  plan              jsonb NOT NULL,
  items             jsonb NOT NULL,
  quoted            jsonb NOT NULL
);

CREATE INDEX IF NOT EXISTS orders_status_idx ON orders (status, created_at);
CREATE INDEX IF NOT EXISTS orders_creator_idx ON orders (created_by, created_at DESC);

CREATE TABLE IF NOT EXISTS login_attempts (
  ip           text NOT NULL,
  window_start timestamptz NOT NULL,
  count        integer NOT NULL,
  PRIMARY KEY (ip, window_start)
);
