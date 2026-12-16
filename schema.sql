-- BJJComm — esquema Postgres (beta)
-- Rode com: psql "$DATABASE_URL" -f schema.sql
-- O server.js também executa este arquivo na inicialização, se existir.

CREATE TABLE IF NOT EXISTS accounts (
  id SERIAL PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  is_moderator BOOLEAN NOT NULL DEFAULT FALSE,
  confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS email_codes (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL,
  code TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  id SERIAL PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  token TEXT UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pending_moderators (
  email TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS profiles (
  account_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  nickname TEXT,
  birthdate DATE NOT NULL,
  belt TEXT NOT NULL,
  belt_degree INTEGER NOT NULL DEFAULT 0,
  academy TEXT NOT NULL,
  academy_custom TEXT,
  professor TEXT NOT NULL,
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  official BOOLEAN NOT NULL DEFAULT FALSE,
  bio TEXT,
  country TEXT,
  state TEXT,
  city TEXT,
  photo_data TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS follows (
  follower_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  followed_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (follower_id, followed_id)
);

CREATE TABLE IF NOT EXISTS posts (
  id SERIAL PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  photo_data TEXT,
  note TEXT,
  rolls INTEGER NOT NULL DEFAULT 0,
  minutes_per_roll INTEGER NOT NULL DEFAULT 6,
  duration_minutes INTEGER NOT NULL DEFAULT 60,
  start_time TIMESTAMPTZ,
  gi TEXT,
  status TEXT NOT NULL DEFAULT 'active', -- active | hidden | removed
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS post_likes (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (account_id, post_id)
);

CREATE TABLE IF NOT EXISTS challenges (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS challenge_entries (
  id SERIAL PRIMARY KEY,
  challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  video_data TEXT,
  title TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS entry_likes (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  entry_id INTEGER NOT NULL REFERENCES challenge_entries(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (account_id, entry_id)
);

CREATE TABLE IF NOT EXISTS reports (
  id SERIAL PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  reporter_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  details TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Comentários nas postagens
CREATE TABLE IF NOT EXISTS comments (
  id SERIAL PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Academias (lista no banco, para aprovar academias novas) e solicitações
CREATE TABLE IF NOT EXISTS academies (name TEXT PRIMARY KEY);

CREATE TABLE IF NOT EXISTS academy_requests (
  id SERIAL PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  location TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_posts_account ON posts(account_id);
CREATE INDEX IF NOT EXISTS idx_posts_created ON posts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reports_post ON reports(post_id);

-- Troféus (semanal da comunidade + mensal) e desafios mensais
CREATE TABLE IF NOT EXISTS trophies (
  id SERIAL PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  challenge_id INTEGER REFERENCES challenges(id) ON DELETE SET NULL,
  entry_id INTEGER REFERENCES challenge_entries(id) ON DELETE SET NULL,
  academy TEXT,
  year INTEGER, month INTEGER,
  awarded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  posted BOOLEAN,
  post_id INTEGER REFERENCES posts(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS monthly_challenges (
  id SERIAL PRIMARY KEY,
  year INTEGER NOT NULL, month INTEGER NOT NULL,
  title TEXT NOT NULL, target_minutes INTEGER NOT NULL,
  description TEXT,
  UNIQUE (year, month)
);

INSERT INTO monthly_challenges (year, month, title, target_minutes, description)
SELECT 2026, 12, 'Desafio 12h de Treinos', 720, 'Complete 12 horas de treino em dezembro. A barrinha vai enchendo com os treinos que você posta.'
WHERE NOT EXISTS (SELECT 1 FROM monthly_challenges WHERE year = 2026 AND month = 12);

-- Desafio da semana inicial (beta)
INSERT INTO challenges (title, description, is_active)
SELECT 'Semana da Raspagem', 'Suba um vídeo da sua raspagem. Os mais curtidos ganham destaque para todos e um troféu/selo.', TRUE
WHERE NOT EXISTS (SELECT 1 FROM challenges WHERE title = 'Semana da Raspagem');

-- Meta semanal (horas, rolas ou dias de treino na semana, segunda a domingo)
CREATE TABLE IF NOT EXISTS weekly_goals (
  id SERIAL PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  week_start DATE NOT NULL,
  type TEXT NOT NULL, -- 'hours' | 'rolls' | 'days'
  target INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, week_start)
);

-- Controle de envio do resumo semanal por e-mail (1 por usuário por semana)
CREATE TABLE IF NOT EXISTS weekly_summary_emails (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  week_start DATE NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (account_id, week_start)
);

-- Eventos da academia (aulão, seminário, graduação, open mat, competição interna) e RSVPs
CREATE TABLE IF NOT EXISTS events (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  type TEXT NOT NULL, -- 'aulão' | 'seminário' | 'graduação' | 'open mat' | 'competição interna'
  event_date TIMESTAMPTZ NOT NULL,
  location TEXT,
  description TEXT,
  max_spots INTEGER,
  created_by INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  academy TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS event_rsvps (
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (event_id, account_id)
);

CREATE INDEX IF NOT EXISTS idx_events_academy ON events(academy, event_date);

-- Desafios em grupo do mês (meta coletiva de horas ou rolas) e membros
CREATE TABLE IF NOT EXISTS group_challenges (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  target_type TEXT NOT NULL, -- 'hours' | 'rolls'
  target_value INTEGER NOT NULL,
  period_year INTEGER NOT NULL,
  period_month INTEGER NOT NULL,
  created_by INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS group_challenge_members (
  challenge_id INTEGER NOT NULL REFERENCES group_challenges(id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (challenge_id, account_id)
);
