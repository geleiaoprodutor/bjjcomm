// BJJComm — servidor standalone (Node + Express + Postgres)
// Não lê nem copia código de nenhum artefato do Muse: construído da especificação.
// Rode: npm install && DATABASE_URL=... SESSION_SECRET=... node server.js
const express = require('express');
const { Pool } = require('pg');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3000;
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_URL && process.env.DATABASE_URL.includes('railway') ? { rejectUnauthorized: false } : undefined });
const SESSION_SECRET = process.env.SESSION_SECRET || 'bjjcomm-dev-secret-troque-em-producao';

// Um erro numa rota não pode derrubar o app inteiro: registra o erro e o
// processo continua no ar (antes, um erro de SQL numa rota fazia o Node
// cair e entrar em loop de reinício, deixando o app fora do ar para todos).
process.on('unhandledRejection', (err) => { console.error('Erro não tratado:', err); });

// ---------- utilidades ----------
const ACADEMIES = [
  'Alliance','AOJ','ARKA','Alan Martins Escola de Jiu-Jitsu','Atos',
  'Braz Brothers Escola de Jiu-Jitsu','Brazilian Top Team','C.T. Boneco Team',
  'Caio Terra Association','Carlson Gracie','Centro de Lutas Bispo',
  'Centro de Treinamento Jeferson Vinícius','CFC - Camilo Fight Center','CheckMat',
  'CT Igor Bezerra Jiu-Jitsu','CT Luna BJJ','CT Nova Era','De La Riva','DreamArt',
  'Escola de Jiu-Jitsu Hygor Peixoto','Escola de Jiu-Jitsu Prof. Eduardo Gordin',
  'Fit Combat Association','Fratres','GMA / Two Brothers Jiu-Jitsu','Gracie Barra',
  'GFTeam','Kaju Jiu-Jitsu','Kactus Escola de Jiu-Jitsu','LB Team Jiu-Jitsu',
  'LV Team - Sergipe','Marx Engel Team','Natural Kombat','Nova União',
  'Sobral Jiu-Jitsu','Team Ivan Lima','Team Salles BJJ'
].sort((a, b) => a.localeCompare(b, 'pt-BR'));
const REPORT_REASONS = ['conteúdo impróprio/nudez','besteira/fora do tema','propaganda/divulgação','spam','outro'];
const EVENT_TYPES = ['aulão','seminário','graduação','open mat','competição interna'];
const MONTHLY_ROLL_TARGET = 36;
const OFFICIAL_EMAIL = 'oficial@bjjcomm.com.br';
async function officialAccountId() {
  const r = await pool.query('SELECT id FROM accounts WHERE email=$1', [OFFICIAL_EMAIL]);
  return r.rows.length ? r.rows[0].id : null;
}
// Toda conta da comunidade segue o perfil oficial do BJJComm (decisão do
// Pedro, 2026-12-15): é por ele que chegam avisos, desafios e convites para
// chamar mais gente. O seguir automático não gera notificação.
async function ensureOfficialFollow(accountId) {
  if (!accountId) return;
  const oid = await officialAccountId();
  if (!oid || String(oid) === String(accountId)) return;
  await pool.query('INSERT INTO follows (follower_id, followed_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [accountId, oid]);
}

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `${salt}$${hash}`;
}
function checkPassword(pw, stored) {
  const [salt, hash] = String(stored).split('$');
  if (!salt || !hash) return false;
  return crypto.timingSafeEqual(Buffer.from(crypto.scryptSync(pw, salt, 64).toString('hex')), Buffer.from(hash));
}
function ageFromBirthdate(bd) {
  const b = new Date(bd); const now = new Date();
  let age = now.getFullYear() - b.getFullYear();
  const m = now.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < b.getDate())) age--;
  return age;
}
function categoryFromAge(age) {
  if (age < 16) return 'Juvenil';
  if (age <= 17) return 'Juvenil';
  if (age <= 29) return 'Adulto';
  if (age <= 35) return 'Master 1';
  if (age <= 40) return 'Master 2';
  if (age <= 45) return 'Master 3';
  if (age <= 50) return 'Master 4';
  if (age <= 55) return 'Master 5';
  return 'Master 6';
}
// Desloca uma data 'YYYY-MM-DD' (uma segunda-feira) em N semanas.
function shiftWeek(isoDate, weeks) {
  const d = new Date(isoDate + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + weeks * 7);
  return d.toISOString().slice(0, 10);
}
// 'YYYY-MM-DD' -> 'DD/MM/AAAA'.
function brDate(iso) { const p = String(iso).split('-'); return `${p[2]}/${p[1]}/${p[0]}`; }
// Academia de exibição: o nome que aparece no perfil (o campo personalizado quando é "Outra academia...").
function displayAcademy(profile) {
  if (!profile) return null;
  return profile.academy === 'Outra academia...' ? (profile.academy_custom || 'Outra') : profile.academy;
}
function norm(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
async function initDb() {
  const schemaPath = path.join(__dirname, 'schema.sql');
  if (fs.existsSync(schemaPath)) await pool.query(fs.readFileSync(schemaPath, 'utf8'));
  // Colunas novas no perfil (frase + localização): criadas sem apagar os perfis que já existem.
  await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS bio TEXT`);
  await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS country TEXT`);
  await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS state TEXT`);
  await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS city TEXT`);
  // Corrige estado digitado errado no perfil ("Sergioe" -> "Sergipe") e tira
  // espaços extras de estado/cidade. Idempotente: depois da primeira vez não
  // acha mais nenhuma linha para corrigir.
  await pool.query(`UPDATE profiles SET state = 'Sergipe' WHERE UPPER(TRIM(state)) = 'SERGIOE'`);
  await pool.query(`UPDATE profiles SET state = TRIM(state) WHERE state IS NOT NULL AND state <> TRIM(state)`);
  await pool.query(`UPDATE profiles SET city = TRIM(city) WHERE city IS NOT NULL AND city <> TRIM(city)`);
  // Selo de professor verificado: o moderador marca quem é professor de verdade.
  await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS verified BOOLEAN NOT NULL DEFAULT FALSE`);
  await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS official BOOLEAN NOT NULL DEFAULT FALSE`);
  // Troféus: posts de troféu (com vídeo do desafio, quando houver) e fim da semana do desafio.
  await pool.query(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS video_data TEXT`);
  await pool.query(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'training'`);
  await pool.query(`ALTER TABLE challenges ADD COLUMN IF NOT EXISTS ends_at TIMESTAMPTZ`);
  // Desafio sem fim marcado termina no domingo da semana em que foi criado.
  await pool.query(`UPDATE challenges SET ends_at = (date_trunc('week', created_at) + INTERVAL '6 days 23 hours 59 minutes') WHERE ends_at IS NULL`);
  await pool.query(`ALTER TABLE challenges ADD COLUMN IF NOT EXISTS starts_at TIMESTAMPTZ`);
  // Pedro decidiu em 2026-12-06 manter a Semana da Raspagem por mais uma
  // semana (o app ainda está em teste): garante o desafio da semana de
  // 07/12 a 13/12/2026, que só aparece na segunda-feira (starts_at). A
  // checagem pela janela do ends_at torna a criação única (não duplica a
  // cada reinício do servidor).
  await pool.query(
    `INSERT INTO challenges (title, description, is_active, starts_at, ends_at)
     SELECT 'Semana da Raspagem', 'Suba um vídeo da sua raspagem. Os mais curtidos ganham destaque para todos e um troféu/selo.', TRUE, '2026-12-07T03:00:00Z', '2026-12-13T23:59:00Z'
   WHERE NOT EXISTS (SELECT 1 FROM challenges WHERE ends_at >= '2026-12-13T00:00:00Z' AND ends_at < '2026-12-14T00:00:00Z')`);
  await pool.query(`CREATE TABLE IF NOT EXISTS trophies (
    id SERIAL PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    kind TEXT NOT NULL, -- weekly | monthly | rolls
    challenge_id INTEGER REFERENCES challenges(id) ON DELETE SET NULL,
    entry_id INTEGER REFERENCES challenge_entries(id) ON DELETE SET NULL,
    academy TEXT,
    year INTEGER, month INTEGER,
    awarded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    posted BOOLEAN, -- NULL = esperando a pessoa decidir se posta no feed
    post_id INTEGER REFERENCES posts(id) ON DELETE SET NULL
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS monthly_challenges (
    id SERIAL PRIMARY KEY,
    year INTEGER NOT NULL, month INTEGER NOT NULL,
    title TEXT NOT NULL, target_minutes INTEGER NOT NULL,
    description TEXT,
    UNIQUE (year, month)
  )`);
  // Desafio mensal de dezembro/2026: 12h de treinos.
  await pool.query(`INSERT INTO monthly_challenges (year, month, title, target_minutes, description)
    SELECT 2026, 12, 'Desafio 12h de Treinos', 720, 'Complete 12 horas de treino em dezembro. A barrinha vai enchendo com os treinos que você posta.'
    WHERE NOT EXISTS (SELECT 1 FROM monthly_challenges WHERE year = 2026 AND month = 12)`);
  // Comentários nas postagens (só quem segue o atleta pode comentar).
  await pool.query(`CREATE TABLE IF NOT EXISTS comments (
    id SERIAL PRIMARY KEY,
    post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  // Academias: a lista agora vive no banco (antes era fixa no código), para
  // que uma academia nova aprovada pelo moderador já apareça para todo mundo.
  await pool.query(`CREATE TABLE IF NOT EXISTS academies (name TEXT PRIMARY KEY)`);
  await pool.query(`INSERT INTO academies (name) SELECT unnest($1::text[]) ON CONFLICT DO NOTHING`, [ACADEMIES]);
  // Solicitação de academia nova: o cliente pede (nome + onde fica) e o
  // moderador aprova ou rejeita na aba Moderação.
  await pool.query(`CREATE TABLE IF NOT EXISTS academy_requests (
    id SERIAL PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    location TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  // Meta semanal (horas, rolas ou dias de treino na semana, segunda a domingo).
  await pool.query(`CREATE TABLE IF NOT EXISTS weekly_goals (
    id SERIAL PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    week_start DATE NOT NULL,
    type TEXT NOT NULL, -- 'hours' | 'rolls' | 'days'
    target INTEGER NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (account_id, week_start)
  )`);
  // Controle de envio do resumo semanal por e-mail (1 por usuário por semana).
  await pool.query(`CREATE TABLE IF NOT EXISTS weekly_summary_emails (
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    week_start DATE NOT NULL,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (account_id, week_start)
  )`);
  // Eventos da academia (aulão, seminário, graduação, open mat, competição interna) e RSVPs.
  await pool.query(`CREATE TABLE IF NOT EXISTS events (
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
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS event_rsvps (
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (event_id, account_id)
  )`);
  // Desafios em grupo do mês (meta coletiva de horas ou rolas) e membros.
  await pool.query(`CREATE TABLE IF NOT EXISTS group_challenges (
    id SERIAL PRIMARY KEY,
    title TEXT NOT NULL,
    target_type TEXT NOT NULL, -- 'hours' | 'rolls'
    target_value INTEGER NOT NULL,
    period_year INTEGER NOT NULL,
    period_month INTEGER NOT NULL,
    created_by INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS group_challenge_members (
    challenge_id INTEGER NOT NULL REFERENCES group_challenges(id) ON DELETE CASCADE,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (challenge_id, account_id)
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS notifications (
    id SERIAL PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    actor_id INTEGER REFERENCES accounts(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    post_id INTEGER,
    entry_id INTEGER,
    text TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    read_at TIMESTAMPTZ
  )`);
  // Perfil oficial do BJJComm DENTRO do app (decisão do Pedro, 2026-12-15):
  // uma conta da própria plataforma, seguida por toda a comunidade, para
  // publicar avisos, desafios e ativações ("chame sua equipe"). A conta não
  // é de uma pessoa: ninguém entra nela; quem publica é o moderador, pela
  // rota /api/moderation/official-posts.
  let official = await pool.query('SELECT id FROM accounts WHERE email=$1', [OFFICIAL_EMAIL]);
  if (!official.rows.length) {
    official = await pool.query(
      'INSERT INTO accounts (email, password_hash, confirmed, is_moderator) VALUES ($1,$2,TRUE,FALSE) RETURNING id',
      [OFFICIAL_EMAIL, hashPassword(crypto.randomBytes(32).toString('hex'))]);
  }
  const officialId = official.rows[0].id;
  await pool.query(
    `INSERT INTO profiles (account_id, name, nickname, birthdate, belt, belt_degree, academy, academy_custom, professor, photo_data, bio, country, state, city, verified, official, updated_at)
     VALUES ($1,'BJJComm','Perfil oficial','1990-01-01','Preta',0,'BJJComm',NULL,'Equipe BJJComm','/icon-512.png','A comunidade do Jiu-Jitsu. Avisos, desafios e novidades para todo mundo do tatame.','Brasil',NULL,NULL,TRUE,TRUE,NOW())
     ON CONFLICT (account_id) DO UPDATE SET name='BJJComm', nickname='Perfil oficial', academy='BJJComm', professor='Equipe BJJComm',
       photo_data='/icon-512.png', bio='A comunidade do Jiu-Jitsu. Avisos, desafios e novidades para todo mundo do tatame.', verified=TRUE, official=TRUE, updated_at=NOW()`,
    [officialId]);
  // Quem já tem conta passa a seguir o oficial agora; quem entrar depois
  // segue ao confirmar o e-mail, entrar ou salvar o perfil.
  await pool.query(
    'INSERT INTO follows (follower_id, followed_id) SELECT id, $1 FROM accounts WHERE id <> $1 ON CONFLICT DO NOTHING',
    [officialId]);
  // Primeira publicação oficial: apresenta o perfil e já chama a galera.
  await pool.query(
    `INSERT INTO posts (account_id, note, rolls, minutes_per_roll, duration_minutes, kind)
     SELECT $1, $2, 0, 6, 0, 'official'
     WHERE NOT EXISTS (SELECT 1 FROM posts WHERE account_id = $1 AND kind = 'official')`,
    [officialId, 'Oss! 🥋 Este é o perfil oficial do BJJComm. Todo mundo da comunidade segue este perfil para receber avisos, desafios e novidades. Viu como ficou bom? Agora chame sua equipe: toque no botão aqui embaixo e convide seus parceiros de treino. Quanto mais gente no tatame, melhor fica a comunidade.']);
}
const MONTH_NAMES_PT = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
// Troféus: roda quando alguém abre o app (sem serviço externo de agenda).
// - Semanal: desafio cuja semana já acabou (domingo 23h59) e ainda sem troféu:
//   o vídeo com mais Oss de CADA academia ganha o Troféu da Comunidade.
// - Mensal: quem completou as horas do desafio do mês ganha o troféu.
// O troféu nasce com posted = NULL: o aviso aparece para o ganhador decidir se posta no feed.
async function checkTrophies(accountId) {
  const ended = await pool.query(
    `SELECT * FROM challenges WHERE ends_at IS NOT NULL AND ends_at < NOW()
     AND NOT EXISTS (SELECT 1 FROM trophies t WHERE t.kind = 'weekly' AND t.challenge_id = challenges.id)`);
  for (const c of ended.rows) {
    const entries = await pool.query(
      `SELECT e.id AS entry_id, e.account_id, e.video_data,
              CASE WHEN pr.academy = 'Outra academia...' THEN pr.academy_custom ELSE pr.academy END AS academy,
              COUNT(l.account_id)::int AS oss
       FROM challenge_entries e
       JOIN profiles pr ON pr.account_id = e.account_id
       LEFT JOIN entry_likes l ON l.entry_id = e.id
       WHERE e.challenge_id = $1 AND e.status = 'active'
       GROUP BY e.id, e.account_id, e.video_data, pr.academy, pr.academy_custom
       ORDER BY academy, oss DESC, e.created_at ASC`, [c.id]);
    const seen = new Set();
    for (const e of entries.rows) {
      if (!e.academy || seen.has(e.academy)) continue;
      seen.add(e.academy);
      await pool.query(
        `INSERT INTO trophies (account_id, kind, challenge_id, entry_id, academy)
         VALUES ($1, 'weekly', $2, $3, $4)
         ON CONFLICT DO NOTHING`, [e.account_id, c.id, e.entry_id, e.academy]);
    }
    await pool.query('UPDATE challenges SET is_active = FALSE WHERE id = $1', [c.id]);
  }
  const mc = await pool.query(
    `SELECT * FROM monthly_challenges WHERE year = EXTRACT(YEAR FROM NOW())::int AND month = EXTRACT(MONTH FROM NOW())::int`);
  if (mc.rows.length) {
    const mins = await pool.query(
      `SELECT COALESCE(SUM(duration_minutes),0)::int AS mins FROM posts
       WHERE account_id = $1 AND status = 'active' AND kind = 'training'
       AND date_trunc('month', created_at) = date_trunc('month', NOW())`, [accountId]);
    if (mins.rows[0].mins >= mc.rows[0].target_minutes) {
      await pool.query(
        `INSERT INTO trophies (account_id, kind, year, month)
         SELECT $1, 'monthly', $2, $3
         WHERE NOT EXISTS (SELECT 1 FROM trophies WHERE account_id = $1 AND kind = 'monthly' AND year = $2 AND month = $3)`,
        [accountId, mc.rows[0].year, mc.rows[0].month]);
    }
  }
  // Troféu do desafio mensal de rolas (36 rolas de 6 min no mês): antes só o
  // desafio de 12h ganhava troféu; quem completava as rolas não ganhava nada.
  const rolls = await pool.query(
    `SELECT COALESCE(SUM(CASE WHEN date_trunc('month', created_at) = date_trunc('month', NOW()) THEN rolls ELSE 0 END),0)::int AS r,
            EXTRACT(YEAR FROM NOW())::int AS y, EXTRACT(MONTH FROM NOW())::int AS m
     FROM posts WHERE account_id = $1 AND status = 'active'`, [accountId]);
  if (rolls.rows[0].r >= MONTHLY_ROLL_TARGET) {
    await pool.query(
      `INSERT INTO trophies (account_id, kind, year, month)
       SELECT $1, 'rolls', $2, $3
       WHERE NOT EXISTS (SELECT 1 FROM trophies WHERE account_id = $1 AND kind = 'rolls' AND year = $2 AND month = $3)`,
      [accountId, rolls.rows[0].y, rolls.rows[0].m]);
  }
}
async function auth(req, res, next) {
  const token = String(req.headers.authorization || '').replace(/^Bearer /i, '');
  if (!token) return res.status(401).json({ error: 'Entre na sua conta para continuar.' });
  const r = await pool.query(
    'SELECT a.* FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.token = $1 AND s.expires_at > NOW()',
    [token]);
  if (!r.rows.length) return res.status(401).json({ error: 'Sessão expirada. Entre de novo.' });
  if (!r.rows[0].confirmed) return res.status(403).json({ error: 'Confirme seu e-mail antes de continuar.' });
  req.user = r.rows[0]; next();
}
function requireModerator(req, res, next) {
  if (!req.user.is_moderator) return res.status(403).json({ error: 'Só moderadores veem a moderação.' });
  next();
}
function publicProfileRow(p) {
  if (!p) return null;
  const age = ageFromBirthdate(p.birthdate);
  return {
    account_id: p.account_id, name: p.name, nickname: p.nickname,
    age, category: categoryFromAge(age), belt: p.belt, belt_degree: p.belt_degree,
    academy: p.academy === 'Outra academia...' ? (p.academy_custom || 'Outra') : p.academy,
    professor: p.professor, photo_data: p.photo_data,
    bio: p.bio, country: p.country, state: p.state, city: p.city,
    verified: !!p.verified, official: !!p.official
  };
}
async function statsFor(accountId) {
  const r = await pool.query(
    `SELECT COUNT(*)::int AS trainings,
            COALESCE(SUM(duration_minutes),0)::int AS mat_minutes,
            COALESCE(SUM(CASE WHEN date_trunc('month', created_at) = date_trunc('month', NOW()) THEN rolls ELSE 0 END),0)::int AS rolls_month,
            COALESCE(SUM(CASE WHEN date_trunc('month', created_at) = date_trunc('month', NOW()) THEN rolls ELSE 0 END),0)::int AS rolls_total_month
     FROM posts WHERE account_id = $1 AND status = 'active'`, [accountId]);
  const seals = await pool.query(
    `SELECT COUNT(*)::int AS seals FROM challenge_entries e
     WHERE e.account_id = $1 AND e.status='active' AND e.id IN (
       SELECT id FROM (SELECT id, RANK() OVER (PARTITION BY challenge_id ORDER BY (SELECT COUNT(*) FROM entry_likes l WHERE l.entry_id = challenge_entries.id) DESC) AS rk FROM challenge_entries) t WHERE rk <= 3
     )`, [accountId]).catch(() => ({ rows: [{ seals: 0 }] }));
  const trophies = await pool.query('SELECT COUNT(*)::int AS n FROM trophies WHERE account_id = $1', [accountId]);
  // Streak: semanas consecutivas com pelo menos 1 treino, contando para trás
  // a partir da semana atual se ela já tem treino, senão da semana passada.
  // As segundas vêm como texto 'YYYY-MM-DD' para não depender de fuso horário.
  const weeks = await pool.query(
    `SELECT DISTINCT to_char(date_trunc('week', created_at), 'YYYY-MM-DD') AS week_start
     FROM posts WHERE account_id = $1 AND status = 'active' AND kind = 'training'
     ORDER BY week_start DESC`, [accountId]);
  const thisMonday = (await pool.query(
    `SELECT to_char(date_trunc('week', NOW()), 'YYYY-MM-DD') AS monday`)).rows[0].monday;
  const trainedWeeks = new Set(weeks.rows.map(r => r.week_start));
  let monday = thisMonday;
  if (!trainedWeeks.has(monday)) monday = shiftWeek(monday, -1);
  let streakWeeks = 0;
  while (trainedWeeks.has(monday)) { streakWeeks++; monday = shiftWeek(monday, -1); }
  return { trainings: r.rows[0].trainings, mat_minutes: r.rows[0].mat_minutes, rolls_month: r.rows[0].rolls_month, seals: seals.rows[0].seals || 0, trophies: trophies.rows[0].n, streak_weeks: streakWeeks };
}
// Semana = segunda a domingo (o Postgres date_trunc('week', ...) começa na segunda).
// Totais de treino de uma semana: horas (1 casa decimal), rolas e dias com treino.
// weekExpr é a expressão SQL da semana (ex.: date_trunc('week', NOW())).
async function weekStats(accountId, weekExpr) {
  const r = await pool.query(
    `SELECT COALESCE(SUM(duration_minutes),0)::float / 60 AS hours,
            COALESCE(SUM(rolls),0)::int AS rolls,
            COUNT(DISTINCT DATE(created_at))::int AS days
     FROM posts
     WHERE account_id = $1 AND status = 'active' AND kind = 'training'
       AND date_trunc('week', created_at) = ${weekExpr}`,
    [accountId]);
  const row = r.rows[0];
  return { hours: Math.round(row.hours * 10) / 10, rolls: row.rolls, days: row.days };
}
// Totais de treino de cada membro da academia numa semana (horas e rolas).
// weekExpr é a expressão SQL da semana. Inclui quem não treinou (0h / 0 rolas).
async function academyWeekTotals(academy, academyCustom, weekExpr) {
  const r = await pool.query(
    `SELECT pr.account_id, pr.name, pr.nickname, pr.photo_data,
            COALESCE(SUM(p.duration_minutes),0)::float / 60 AS hours,
            COALESCE(SUM(p.rolls),0)::int AS rolls
     FROM profiles pr
     LEFT JOIN posts p ON p.account_id = pr.account_id
       AND p.status = 'active' AND p.kind = 'training'
       AND date_trunc('week', p.created_at) = ${weekExpr}
     WHERE (pr.academy = $1 OR (pr.academy = 'Outra academia...' AND pr.academy_custom = $2))
     GROUP BY pr.account_id, pr.name, pr.nickname, pr.photo_data`,
    [academy, academyCustom]);
  return r.rows.map(row => ({ account_id: row.account_id, name: row.name, nickname: row.nickname, photo_data: row.photo_data, hours: Math.round(row.hours * 10) / 10, rolls: row.rolls }));
}
async function postsWithMeta(accountId, whereSql, params) {
  const r = await pool.query(
    `SELECT p.id, p.account_id, p.photo_data AS post_photo_data, p.video_data, p.kind, p.note, p.rolls, p.minutes_per_roll, p.duration_minutes, p.start_time, p.gi, p.status, p.created_at, pr.name, pr.nickname, pr.birthdate, pr.belt, pr.belt_degree, pr.academy, pr.academy_custom, pr.professor, pr.photo_data, pr.verified, pr.official,
            (SELECT COUNT(*)::int FROM post_likes l WHERE l.post_id = p.id) AS oss_count,
            EXISTS(SELECT 1 FROM post_likes l WHERE l.post_id = p.id AND l.account_id = $1) AS oss_by_me,
            (SELECT COUNT(*)::int FROM comments c WHERE c.post_id = p.id) AS comment_count,
            (EXISTS(SELECT 1 FROM follows f WHERE f.follower_id = $1 AND f.followed_id = p.account_id) OR p.account_id = $1) AS can_comment,
            (EXISTS(SELECT 1 FROM follows f WHERE f.follower_id = $1 AND f.followed_id = p.account_id)) AS following
     FROM posts p JOIN profiles pr ON pr.account_id = p.account_id
     WHERE p.status = 'active' ${whereSql}
     ORDER BY p.created_at DESC LIMIT 100`, params);
  return r.rows.map(row => ({
    id: row.id, account_id: row.account_id, photo_data: row.post_photo_data ? '/api/media/post/' + row.id + '/photo' : null, video_data: row.video_data ? '/api/media/post/' + row.id + '/video' : null, kind: row.kind, note: row.note,
    rolls: row.rolls, minutes_per_roll: row.minutes_per_roll,
    total_roll_minutes: row.rolls * row.minutes_per_roll,
    duration_minutes: row.duration_minutes, start_time: row.start_time, gi: row.gi,
    created_at: row.created_at, oss_count: row.oss_count, oss_by_me: row.oss_by_me,
    comment_count: row.comment_count, can_comment: row.can_comment, following: row.following,
    athlete: publicProfileRow(row)
  }));
}
// Notificações internas (o sininho): avisa o dono quando alguém dá Oss,
// comenta ou começa a seguir. Nunca pode derrubar a ação principal.
async function notify(recipientId, actorId, type, postId, entryId, text) {
  if (!recipientId || String(recipientId) === String(actorId)) return;
  try {
    await pool.query('INSERT INTO notifications (account_id, actor_id, type, post_id, entry_id, text) VALUES ($1,$2,$3,$4,$5,$6)',
      [recipientId, actorId, type, postId || null, entryId || null, text || null]);
  } catch { /* ignora: a ação principal já aconteceu */ }
}
app.get('/api/notifications', auth, async (req, res) => {
  const r = await pool.query(
    `SELECT n.*, pr.name AS actor_name, pr.nickname AS actor_nickname, pr.photo_data AS actor_photo
     FROM notifications n LEFT JOIN profiles pr ON pr.account_id = n.actor_id
     WHERE n.account_id = $1 ORDER BY n.created_at DESC LIMIT 30`, [req.user.id]);
  const u = await pool.query('SELECT COUNT(*)::int AS n FROM notifications WHERE account_id=$1 AND read_at IS NULL', [req.user.id]);
  res.json({ notifications: r.rows, unread: u.rows[0].n });
});
app.post('/api/notifications/read', auth, async (req, res) => {
  await pool.query('UPDATE notifications SET read_at = NOW() WHERE account_id=$1 AND read_at IS NULL', [req.user.id]);
  res.json({ ok: true });
});
async function sendEmail(to, subject, text) {
  // Sem RESEND_API_KEY: NÃO inventa entrega.
  if (!process.env.RESEND_API_KEY) return { delivered: false, test_inbox: true };
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.RESEND_FROM || 'noreply@bjjcomm.com.br', to, subject, text })
    });
    return { delivered: res.ok, test_inbox: !res.ok };
  } catch { return { delivered: false, test_inbox: true }; }
}
async function sendEmailCode(email, code) {
  return sendEmail(email, 'Seu código BJJComm', `Seu código de confirmação BJJComm é: ${code}`);
}

// ---------- rotas públicas ----------
app.get('/api/health', (req, res) => res.json({ ok: true, app: 'BJJComm', beta: true }));
app.get('/api/academies', async (req, res) => {
  const r = await pool.query('SELECT name FROM academies ORDER BY name');
  res.json({ academies: r.rows.map(x => x.name) });
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password || password.length < 6) return res.status(400).json({ error: 'Informe e-mail e uma senha com pelo menos 6 caracteres.' });
    const em = String(email).toLowerCase().trim();
    await pool.query('INSERT INTO accounts (email, password_hash) VALUES ($1,$2) ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash',
      [em, hashPassword(password)]);
    // Reaproveita um código ainda válido: se a pessoa tocar em "Criar conta" de
    // novo, o mesmo código é reenviado — o código do primeiro e-mail continua
    // valendo, em vez de ser apagado e trocado por outro.
    const existing = await pool.query("SELECT code FROM email_codes WHERE email=$1 AND expires_at > NOW() ORDER BY created_at DESC LIMIT 1", [em]);
    let code;
    if (existing.rows.length) {
      code = existing.rows[0].code;
    } else {
      code = String(Math.floor(100000 + Math.random() * 900000));
      await pool.query("DELETE FROM email_codes WHERE email=$1", [em]);
      await pool.query("INSERT INTO email_codes (email, code, expires_at) VALUES ($1,$2, NOW() + INTERVAL '15 minutes')",
        [em, code]);
    }
    const sent = await sendEmailCode(em, code);
    // Beta: sem provedor de e-mail, o código aparece na tela / caixa de teste.
    res.json({ ok: true, email_sent: sent.delivered, test_code: sent.test_inbox ? code : undefined,
      message: sent.delivered ? 'Código enviado para seu e-mail.' : 'Sem provedor de e-mail configurado (beta): o código aparece na tela e na caixa de entrada de teste dentro do app.' });
  } catch (e) { res.status(500).json({ error: 'Não foi possível criar a conta: ' + e.message }); }
});

app.post('/api/auth/confirm', async (req, res) => {
  try {
    const { email, code } = req.body;
    const em = String(email || '').toLowerCase().trim();
    const r = await pool.query('SELECT * FROM email_codes WHERE email=$1 AND code=$2 AND expires_at > NOW() ORDER BY created_at DESC LIMIT 1', [em, String(code || '').trim()]);
    if (!r.rows.length) return res.status(400).json({ error: 'Código inválido ou vencido.' });
    const count = await pool.query('SELECT COUNT(*)::int AS n FROM accounts WHERE confirmed = TRUE');
    const pending = await pool.query('SELECT 1 FROM pending_moderators WHERE email=$1', [em]);
    const isFirst = count.rows[0].n === 0;
    const upd = await pool.query(
      'UPDATE accounts SET confirmed = TRUE, is_moderator = is_moderator OR $2 OR $3 WHERE email=$1 RETURNING id, email, is_moderator',
      [em, isFirst, pending.rows.length > 0]);
    await pool.query('DELETE FROM email_codes WHERE email=$1', [em]);
    await ensureOfficialFollow(upd.rows[0].id);
    res.json({ ok: true, is_moderator: upd.rows[0].is_moderator, first_account: isFirst });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const r = await pool.query('SELECT * FROM accounts WHERE email=$1', [String(email || '').toLowerCase().trim()]);
    if (!r.rows.length || !checkPassword(password || '', r.rows[0].password_hash))
      return res.status(401).json({ error: 'E-mail ou senha inválidos.' });
    if (!r.rows[0].confirmed) return res.status(403).json({ error: 'Confirme seu e-mail com o código de 6 dígitos antes de entrar.', needs_confirmation: true });
    await ensureOfficialFollow(r.rows[0].id);
    const token = crypto.randomBytes(32).toString('hex');
    await pool.query("INSERT INTO sessions (account_id, token, expires_at) VALUES ($1,$2, NOW() + INTERVAL '30 days')", [r.rows[0].id, token]);
    res.json({ ok: true, token, is_moderator: r.rows[0].is_moderator });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Config pública do app (o Client ID do Google não é segredo: ele aparece
// no botão de login no navegador de qualquer visitante).
app.get('/api/config', (req, res) => {
    res.json({ google_client_id: process.env.GOOGLE_CLIENT_ID || '' });
});

// Entrar com Google: o navegador manda o ID token que o botão oficial do
// Google gerou; o servidor valida o token direto com o Google (audiência =
// nosso Client ID, e-mail verificado) e entra na conta daquele e-mail —
// criando a conta já confirmada se for a primeira vez.
app.post('/api/auth/google', async (req, res) => {
    try {
          const clientId = process.env.GOOGLE_CLIENT_ID || '';
          if (!clientId) return res.status(503).json({ error: 'Login com Google ainda não está ativo.' });
          const credential = String((req.body || {}).credential || '');
          if (!credential) return res.status(400).json({ error: 'Credencial do Google não recebida.' });
          const vr = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential));
          if (!vr.ok) return res.status(401).json({ error: 'Não foi possível validar o login do Google.' });
          const info = await vr.json();
          if (info.aud !== clientId) return res.status(401).json({ error: 'Credencial do Google inválida.' });
          if (info.email_verified !== 'true' && info.email_verified !== true)
                  return res.status(401).json({ error: 'O e-mail dessa conta Google não está verificado.' });
          const em = String(info.email || '').toLowerCase().trim();
          if (!em) return res.status(401).json({ error: 'O Google não informou o e-mail.' });
          let r = await pool.query('SELECT * FROM accounts WHERE email=$1', [em]);
          if (!r.rows.length) {
                  const pending = await pool.query('SELECT 1 FROM pending_moderators WHERE email=$1', [em]);
                  await pool.query('INSERT INTO accounts (email, password_hash, confirmed, is_moderator) VALUES ($1,$2,TRUE,$3)',
                                           [em, hashPassword(crypto.randomBytes(32).toString('hex')), pending.rows.length > 0]);
                  r = await pool.query('SELECT * FROM accounts WHERE email=$1', [em]);
          } else if (!r.rows[0].confirmed) {
                  await pool.query('UPDATE accounts SET confirmed = TRUE WHERE email=$1', [em]);
          }
          await ensureOfficialFollow(r.rows[0].id);
          const token = crypto.randomBytes(32).toString('hex');
          await pool.query("INSERT INTO sessions (account_id, token, expires_at) VALUES ($1,$2, NOW() + INTERVAL '30 days')", [r.rows[0].id, token]);
          res.json({ ok: true, token, is_moderator: r.rows[0].is_moderator });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/auth/logout', auth, async (req, res) => {
  const token = String(req.headers.authorization || '').replace(/^Bearer /i, '');
  await pool.query('DELETE FROM sessions WHERE token=$1', [token]);
  res.json({ ok: true });
});

// Caixa de entrada de teste (beta): mostra o último código gerado para o e-mail.
app.get('/api/test-inbox', async (req, res) => {
  const em = String(req.query.email || '').toLowerCase().trim();
  if (!em) return res.status(400).json({ error: 'Informe o e-mail.' });
  const r = await pool.query('SELECT code, expires_at FROM email_codes WHERE email=$1 ORDER BY created_at DESC LIMIT 1', [em]);
  res.json({ email: em, code: r.rows[0] ? r.rows[0].code : null, expires_at: r.rows[0] ? r.rows[0].expires_at : null,
    note: 'Beta: sem provedor de e-mail configurado, o código aparece aqui. Com a Resend configurada, ele chega por e-mail de verdade.' });
});

// ---------- perfil ----------
app.get('/api/me', auth, async (req, res) => {
  await ensureOfficialFollow(req.user.id);
  const p = await pool.query('SELECT * FROM profiles WHERE account_id=$1', [req.user.id]);
  // A data de nascimento e a academia personalizada só vão para o próprio dono do perfil (nunca para outros atletas).
  const prof = p.rows[0] ? { ...publicProfileRow(p.rows[0]), birthdate: p.rows[0].birthdate, academy_custom: p.rows[0].academy_custom } : null;
  res.json({ account: { id: req.user.id, email: req.user.email, is_moderator: req.user.is_moderator }, profile: prof, has_profile: !!p.rows.length });
});

app.get('/api/me/timeline', auth, async (req, res) => {
  // Linha do tempo do próprio perfil: postagens e conquistas (troféus) juntas,
  // da mais nova para a mais antiga — pedido do Pedro (2026-12-06): ao abrir o
  // Perfil, a pessoa vê tudo que postou e conquistou em ordem cronológica.
  const posts = await postsWithMeta(req.user.id, 'AND p.account_id = $2', [req.user.id, req.user.id]);
  const t = await pool.query(
    `SELECT t.id, t.kind, t.academy, t.year, t.month, t.awarded_at, t.post_id, c.title AS challenge_title, mc.title AS monthly_title
     FROM trophies t
     LEFT JOIN challenges c ON c.id = t.challenge_id
     LEFT JOIN monthly_challenges mc ON mc.year = t.year AND mc.month = t.month
     WHERE t.account_id = $1 ORDER BY t.awarded_at DESC`, [req.user.id]);
  const items = [
    ...posts.map(p => ({ type: 'post', at: p.created_at, post: p })),
    // Troféu já postado no feed aparece como postagem (kind 'trophy'), então
    // aqui só entram os troféus que não viraram postagem, para não duplicar.
    ...t.rows.filter(x => !x.post_id).map(x => ({ type: 'trophy', at: x.awarded_at, trophy: { id: x.id, kind: x.kind, academy: x.academy, year: x.year, month: x.month, month_name: x.month ? MONTH_NAMES_PT[x.month - 1] : null, challenge_title: x.challenge_title, monthly_title: x.kind === 'rolls' ? 'Desafio mensal de rolas' : x.monthly_title } }))
  ].sort((a, b) => new Date(b.at) - new Date(a.at));
  res.json({ items });
});
app.post('/api/profile', auth, async (req, res) => {
  try {
    const { name, nickname, birthdate, belt, belt_degree, academy, academy_custom, academy_location, professor, photo_data, bio, country, state, city } = req.body;
    if (!name || !birthdate || !belt || !academy || !professor)
      return res.status(400).json({ error: 'Preencha nome, data de nascimento, faixa, academia e nome do mestre/professor.' });
    const age = ageFromBirthdate(birthdate);
    const belts = ['Branca','Azul','Roxa','Marrom','Preta'];
    if (!belts.includes(belt)) return res.status(400).json({ error: 'Faixa inválida.' });
    if (age < 18 && !['Branca','Azul','Roxa'].includes(belt))
      return res.status(400).json({ error: 'Para juvenil (menor de 18), a IBJJF só permite faixa branca, azul ou roxa.' });
    if (academy !== 'Outra academia...') {
      const ok = await pool.query('SELECT 1 FROM academies WHERE name=$1', [academy]);
      if (!ok.rows.length) return res.status(400).json({ error: 'Academia inválida.' });
    }
    await pool.query(
      `INSERT INTO profiles (account_id, name, nickname, birthdate, belt, belt_degree, academy, academy_custom, professor, photo_data, bio, country, state, city, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14, NOW())
       ON CONFLICT (account_id) DO UPDATE SET name=EXCLUDED.name, nickname=EXCLUDED.nickname, birthdate=EXCLUDED.birthdate,
       belt=EXCLUDED.belt, belt_degree=EXCLUDED.belt_degree, academy=EXCLUDED.academy, academy_custom=EXCLUDED.academy_custom,
       professor=EXCLUDED.professor, photo_data=EXCLUDED.photo_data, bio=EXCLUDED.bio, country=EXCLUDED.country, state=EXCLUDED.state, city=EXCLUDED.city, updated_at=NOW()`,
      [req.user.id, name, nickname || null, birthdate, belt, parseInt(belt_degree || 0), academy, academy_custom || null, professor, photo_data || null, bio || null, country || null, state ? String(state).trim() : null, city ? String(city).trim() : null]);
    // Academia nova ("Outra academia..."): vira uma solicitação pendente para
    // o moderador aprovar na aba Moderação — o cliente já fica com a academia
    // no perfil, e depois que aprovar ela entra na lista para todo mundo.
    if (academy === 'Outra academia...' && academy_custom) {
      await pool.query(
        `INSERT INTO academy_requests (account_id, name, location)
         SELECT $1, $2, $3 WHERE NOT EXISTS (
           SELECT 1 FROM academy_requests WHERE LOWER(TRIM(name)) = LOWER(TRIM($2)) AND status IN ('pending','approved'))`,
        [req.user.id, String(academy_custom).trim(), academy_location ? String(academy_location).trim() : null]);
    }
    await ensureOfficialFollow(req.user.id);
    const p = await pool.query('SELECT * FROM profiles WHERE account_id=$1', [req.user.id]);
    res.json({ ok: true, profile: publicProfileRow(p.rows[0]) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/athletes/search', auth, async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ athletes: [] });
// Busca sem se importar com acento: "Joao" acha "João" (pedido do Pedro,
  // 2026-12-06). A busca é normalizada aqui e nome/apelido passam por
  // translate no SQL, que tira os acentos dos dois lados da comparação.
  const qNorm = q.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const like = `%${qNorm}%`;
  const r = await pool.query(
    `SELECT p.*, EXISTS(SELECT 1 FROM follows f WHERE f.follower_id = $2 AND f.followed_id = p.account_id) AS following
     FROM profiles p
     WHERE translate(LOWER(p.name), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn') LIKE $1
        OR translate(LOWER(COALESCE(p.nickname, '')), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn') LIKE $1
       ORDER BY p.name LIMIT 20`,
    [like, req.user.id]);
  res.json({ athletes: r.rows.map(p => ({ ...publicProfileRow(p), following: p.following, is_me: p.account_id === req.user.id })) });
});

app.get('/api/athletes/:id', auth, async (req, res) => {
  const p = await pool.query('SELECT * FROM profiles WHERE account_id=$1', [req.params.id]);
  if (!p.rows.length) return res.status(404).json({ error: 'Atleta não encontrado.' });
  const posts = await postsWithMeta(req.user.id, 'AND p.account_id = $2', [req.user.id, req.params.id]);
  const following = await pool.query('SELECT 1 FROM follows WHERE follower_id=$1 AND followed_id=$2', [req.user.id, req.params.id]);
  const counts = await pool.query('SELECT (SELECT COUNT(*)::int FROM follows WHERE followed_id=$1) AS followers, (SELECT COUNT(*)::int FROM follows WHERE follower_id=$1) AS following', [req.params.id]);
  res.json({ athlete: publicProfileRow(p.rows[0]), stats: await statsFor(req.params.id), posts, following: following.rows.length > 0, is_me: String(req.params.id) === String(req.user.id), followers_count: counts.rows[0].followers, following_count: counts.rows[0].following });
});

// Listas de Seguindo e Seguidores de qualquer atleta (o perfil dele mostra os números; tocar abre a lista)
app.get('/api/athletes/:id/following', auth, async (req, res) => {
  const r = await pool.query(
    `SELECT p.* FROM profiles p JOIN follows f ON f.followed_id = p.account_id
     WHERE f.follower_id = $1 ORDER BY p.name`, [req.params.id]);
  res.json({ athletes: r.rows.map(p => ({ ...publicProfileRow(p), following: true, is_me: p.account_id === req.user.id })) });
});
app.get('/api/athletes/:id/followers', auth, async (req, res) => {
  const r = await pool.query(
    `SELECT p.*, EXISTS(SELECT 1 FROM follows f2 WHERE f2.follower_id = $2 AND f2.followed_id = p.account_id) AS following
     FROM profiles p JOIN follows f ON f.follower_id = p.account_id
     WHERE f.followed_id = $1 ORDER BY p.name`, [req.params.id, req.user.id]);
  res.json({ athletes: r.rows.map(p => ({ ...publicProfileRow(p), following: p.following, is_me: p.account_id === req.user.id })) });
});

app.post('/api/follow/:id', auth, async (req, res) => {
  if (String(req.params.id) === String(req.user.id)) return res.status(400).json({ error: 'Você não pode seguir a si mesmo.' });
  const ins = await pool.query('INSERT INTO follows (follower_id, followed_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [req.user.id, req.params.id]);
  const oid = await officialAccountId();
  if (ins.rowCount && String(req.params.id) !== String(oid)) await notify(req.params.id, req.user.id, 'follow', null, null, null);
  res.json({ ok: true, following: true });
});
app.delete('/api/follow/:id', auth, async (req, res) => {
  const oid = await officialAccountId();
  if (String(req.params.id) === String(oid))
    return res.status(400).json({ error: 'O perfil oficial do BJJComm é seguido por toda a comunidade.' });
  await pool.query('DELETE FROM follows WHERE follower_id=$1 AND followed_id=$2', [req.user.id, req.params.id]);
  res.json({ ok: true, following: false });
});

// Listas de Seguindo e Seguidores do meu perfil
app.get('/api/me/following', auth, async (req, res) => {
  const r = await pool.query(
    `SELECT p.* FROM profiles p JOIN follows f ON f.followed_id = p.account_id
     WHERE f.follower_id = $1 ORDER BY p.name`, [req.user.id]);
  res.json({ athletes: r.rows.map(p => ({ ...publicProfileRow(p), following: true, is_me: false })) });
});
app.get('/api/me/followers', auth, async (req, res) => {
  const r = await pool.query(
    `SELECT p.*, EXISTS(SELECT 1 FROM follows f2 WHERE f2.follower_id = $2 AND f2.followed_id = p.account_id) AS following
     FROM profiles p JOIN follows f ON f.follower_id = p.account_id
     WHERE f.followed_id = $1 ORDER BY p.name`, [req.user.id, req.user.id]);
  res.json({ athletes: r.rows.map(p => ({ ...publicProfileRow(p), following: p.following, is_me: false })) });
});

// ---------- posts / feeds ----------
app.post('/api/posts', auth, async (req, res) => {
  try {
    const { photo_data, video_data, note, rolls, minutes_per_roll, duration_minutes, start_time, gi } = req.body;
    // Post de treino: foto OU vídeo de até 30s (regra do Pedro, 2026-12-06,
    // igual ao Strava). A duração é conferida no app antes de enviar.
    if (!photo_data && !video_data) return res.status(400).json({ error: 'O post precisa de uma foto ou de um vídeo de até 30s do treino.' });
    if (video_data && !String(video_data).startsWith('data:video/')) return res.status(400).json({ error: 'Arquivo de vídeo inválido.' });
    const r = await pool.query(
      'INSERT INTO posts (account_id, photo_data, video_data, note, rolls, minutes_per_roll, duration_minutes, start_time, gi) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id',
      [req.user.id, photo_data || null, video_data || null, note || null, parseInt(rolls || 0), parseInt(minutes_per_roll || 6), parseInt(duration_minutes || 60), start_time || null, gi || null]);
    res.json({ ok: true, id: r.rows[0].id });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/feed/for-you', auth, async (req, res) => {
  const posts = await postsWithMeta(req.user.id, 'AND (p.account_id = $2 OR p.account_id IN (SELECT followed_id FROM follows WHERE follower_id = $2))', [req.user.id, req.user.id]);
  res.json({ posts });
});

app.get('/api/feed/community', auth, async (req, res) => {
  const me = await pool.query('SELECT academy, academy_custom FROM profiles WHERE account_id=$1', [req.user.id]);
  if (!me.rows.length) return res.json({ posts: [], entries: [], member_count: 0, needs_profile: true });
  const ac = me.rows[0];
  const academyName = ac.academy === 'Outra academia...' ? ac.academy_custom : ac.academy;
  // O perfil oficial do BJJComm aparece na Comunidade de todas as academias:
  // os avisos e ativações dele são para a comunidade inteira, não para uma
  // academia só.
  const posts = await postsWithMeta(req.user.id, 'AND (pr.official = TRUE OR pr.academy = $2 OR (pr.academy = $3 AND pr.academy_custom = $4))',
    [req.user.id, ac.academy, 'Outra academia...', ac.academy_custom]);
  // Quantas pessoas estão nessa comunidade (só o número, sem listar quem são).
  const mc = await pool.query(
    `SELECT COUNT(*)::int AS n FROM profiles pr WHERE (pr.academy = $1 OR (pr.academy = 'Outra academia...' AND pr.academy_custom = $2))`,
    [ac.academy, ac.academy_custom]);
  // Vídeos do desafio da semana também aparecem aqui, na Comunidade da
  // academia, para captar Oss — o Oss dado aqui é o mesmo do Desafios
  // (mesmo vídeo, mesma contagem, vale para o Troféu da Comunidade).
  const en = await pool.query(
    `SELECT e.*, c.title AS challenge_title, pr.name, pr.nickname, pr.birthdate, pr.belt, pr.belt_degree, pr.academy, pr.academy_custom, pr.professor, pr.photo_data, pr.verified, pr.bio, pr.country, pr.state, pr.city,
            (SELECT COUNT(*)::int FROM entry_likes l WHERE l.entry_id = e.id) AS oss_count,
            EXISTS(SELECT 1 FROM entry_likes l WHERE l.entry_id = e.id AND l.account_id = $1) AS oss_by_me
     FROM challenge_entries e
     JOIN challenges c ON c.id = e.challenge_id AND c.is_active = TRUE
     JOIN profiles pr ON pr.account_id = e.account_id
     WHERE e.status = 'active' AND (pr.academy = $2 OR (pr.academy = 'Outra academia...' AND pr.academy_custom = $3))
     ORDER BY e.created_at DESC`,
    [req.user.id, ac.academy, ac.academy_custom]);
  const entries = en.rows.map(row => ({
    id: row.id, account_id: row.account_id, video_data: row.video_data ? '/api/media/entry/' + row.id + '/video' : null, title: row.title,
    challenge_title: row.challenge_title, created_at: row.created_at,
    oss_count: row.oss_count, oss_by_me: row.oss_by_me, athlete: publicProfileRow(row)
  }));
  res.json({ posts, entries, member_count: mc.rows[0].n, academy: academyName });
});

// ---------- ranking semanal da academia e eventos ----------
// Ranking da semana atual (segunda a domingo) entre os membros da academia.
app.get('/api/community/weekly-ranking', auth, async (req, res) => {
  try {
    const wk = (await pool.query(`SELECT to_char(date_trunc('week', NOW()), 'YYYY-MM-DD') AS week_start`)).rows[0];
    const me = await pool.query('SELECT academy, academy_custom FROM profiles WHERE account_id=$1', [req.user.id]);
    if (!me.rows.length) {
      return res.json({ week_start: wk.week_start, by_hours: [], by_rolls: [], my_position_hours: null, my_position_rolls: null, my_hours: 0, my_rolls: 0 });
    }
    const totals = await academyWeekTotals(me.rows[0].academy, me.rows[0].academy_custom, `date_trunc('week', NOW())`);
    const trained = totals.filter(t => t.hours > 0 || t.rolls > 0);
    const byHours = [...trained].sort((a, b) => b.hours - a.hours || b.rolls - a.rolls || String(a.name).localeCompare(String(b.name), 'pt-BR'));
    const byRolls = [...trained].sort((a, b) => b.rolls - a.rolls || b.hours - a.hours || String(a.name).localeCompare(String(b.name), 'pt-BR'));
    const meRow = totals.find(t => String(t.account_id) === String(req.user.id));
    const myHours = meRow ? meRow.hours : 0;
    const myRolls = meRow ? meRow.rolls : 0;
    const posHours = myHours > 0 ? byHours.findIndex(t => String(t.account_id) === String(req.user.id)) + 1 : 0;
    const posRolls = myRolls > 0 ? byRolls.findIndex(t => String(t.account_id) === String(req.user.id)) + 1 : 0;
    res.json({ week_start: wk.week_start,
      by_hours: byHours.slice(0, 10), by_rolls: byRolls.slice(0, 10),
      my_position_hours: posHours || null, my_position_rolls: posRolls || null,
      my_hours: myHours, my_rolls: myRolls });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Próximos eventos da academia do usuário (com vagas e se ele confirmou presença).
app.get('/api/community/events', auth, async (req, res) => {
  try {
    const me = await pool.query('SELECT academy, academy_custom FROM profiles WHERE account_id=$1', [req.user.id]);
    if (!me.rows.length) return res.json({ events: [] });
    const r = await pool.query(
      `SELECT e.*, (SELECT COUNT(*)::int FROM event_rsvps x WHERE x.event_id = e.id) AS rsvp_count,
              EXISTS(SELECT 1 FROM event_rsvps x WHERE x.event_id = e.id AND x.account_id = $2) AS rsvp_by_me
       FROM events e WHERE e.academy = $1 AND e.event_date >= NOW() - INTERVAL '1 hour' ORDER BY e.event_date ASC`,
      [displayAcademy(me.rows[0]), req.user.id]);
    res.json({ events: r.rows.map(e => ({ id: e.id, title: e.title, type: e.type, event_date: e.event_date,
      location: e.location, description: e.description, max_spots: e.max_spots, academy: e.academy,
      created_by: e.created_by, created_at: e.created_at,
      rsvp_count: e.rsvp_count, spots_left: e.max_spots == null ? null : Math.max(0, e.max_spots - e.rsvp_count),
      rsvp_by_me: e.rsvp_by_me })) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Criar evento da academia (só moderador; o evento é da academia dele).
app.post('/api/community/events', auth, requireModerator, async (req, res) => {
  try {
    const { title, type, event_date, location, description, max_spots } = req.body;
    if (!title || !String(title).trim()) return res.status(400).json({ error: 'Informe o título do evento.' });
    if (!EVENT_TYPES.includes(type)) return res.status(400).json({ error: 'Tipo de evento inválido.', types: EVENT_TYPES });
    const when = new Date(event_date);
    if (isNaN(when.getTime()) || when <= new Date()) return res.status(400).json({ error: 'Informe uma data futura para o evento.' });
    const me = await pool.query('SELECT academy, academy_custom FROM profiles WHERE account_id=$1', [req.user.id]);
    if (!me.rows.length) return res.status(400).json({ error: 'Complete seu perfil antes de criar um evento.' });
    const spots = max_spots == null || max_spots === '' ? null : parseInt(max_spots, 10);
    if (spots !== null && (!Number.isInteger(spots) || spots < 1)) return res.status(400).json({ error: 'Número de vagas inválido.' });
    const r = await pool.query(
      'INSERT INTO events (title, type, event_date, location, description, max_spots, created_by, academy) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
      [String(title).trim(), type, when.toISOString(), location || null, description || null, spots, req.user.id, displayAcademy(me.rows[0])]);
    res.json({ ok: true, id: r.rows[0].id });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Confirmar / cancelar presença num evento (toggle; respeita o limite de vagas).
app.post('/api/community/events/:id/rsvp', auth, async (req, res) => {
  try {
    const ev = await pool.query('SELECT id, max_spots FROM events WHERE id=$1', [req.params.id]);
    if (!ev.rows.length) return res.status(404).json({ error: 'Evento não encontrado.' });
    const has = await pool.query('SELECT 1 FROM event_rsvps WHERE event_id=$1 AND account_id=$2', [req.params.id, req.user.id]);
    if (has.rows.length) {
      await pool.query('DELETE FROM event_rsvps WHERE event_id=$1 AND account_id=$2', [req.params.id, req.user.id]);
      return res.json({ ok: true, rsvp: false });
    }
    if (ev.rows[0].max_spots != null) {
      const n = await pool.query('SELECT COUNT(*)::int AS n FROM event_rsvps WHERE event_id=$1', [req.params.id]);
      if (n.rows[0].n >= ev.rows[0].max_spots) return res.status(400).json({ error: 'Vagas esgotadas.' });
    }
    await pool.query('INSERT INTO event_rsvps (event_id, account_id) VALUES ($1,$2)', [req.params.id, req.user.id]);
    res.json({ ok: true, rsvp: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Excluir evento: só quem criou (ou um moderador) pode apagar — ex.: quando
// o evento é cancelado (pedido do Pedro em 2026-12-06). As confirmações de
// presença somem junto (a tabela event_rsvps tem ON DELETE CASCADE).
app.delete('/api/community/events/:id', auth, async (req, res) => {
  try {
    const ev = await pool.query('SELECT id, created_by FROM events WHERE id=$1', [req.params.id]);
    if (!ev.rows.length) return res.status(404).json({ error: 'Evento não encontrado.' });
    if (ev.rows[0].created_by !== req.user.id && !req.user.is_moderator)
      return res.status(403).json({ error: 'Só quem criou o evento pode excluí-lo.' });
    await pool.query('DELETE FROM events WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/posts/:id/oss', auth, async (req, res) => {
  const p = await pool.query('SELECT id, account_id FROM posts WHERE id=$1 AND status=$2', [req.params.id, 'active']);
  if (!p.rows.length) return res.status(404).json({ error: 'Post não encontrado.' });
  const has = await pool.query('SELECT 1 FROM post_likes WHERE account_id=$1 AND post_id=$2', [req.user.id, req.params.id]);
  if (has.rows.length) await pool.query('DELETE FROM post_likes WHERE account_id=$1 AND post_id=$2', [req.user.id, req.params.id]);
  else { await pool.query('INSERT INTO post_likes (account_id, post_id) VALUES ($1,$2)', [req.user.id, req.params.id]); await notify(p.rows[0].account_id, req.user.id, 'oss_post', req.params.id, null, null); }
  const n = await pool.query('SELECT COUNT(*)::int AS n FROM post_likes WHERE post_id=$1', [req.params.id]);
  res.json({ ok: true, oss_count: n.rows[0].n, oss_by_me: !has.rows.length });
});

// Quem deu Oss no post (nome, apelido e foto de quem deu).
app.get('/api/posts/:id/oss', auth, async (req, res) => {
  const r = await pool.query(
    `SELECT pr.account_id, pr.name, pr.nickname, pr.photo_data FROM post_likes l
     JOIN profiles pr ON pr.account_id = l.account_id WHERE l.post_id=$1 ORDER BY pr.name`, [req.params.id]);
  res.json({ people: r.rows });
});
// Quem deu Oss no vídeo do desafio.
app.get('/api/challenge-entries/:id/oss', auth, async (req, res) => {
  const r = await pool.query(
    `SELECT pr.account_id, pr.name, pr.nickname, pr.photo_data FROM entry_likes l
     JOIN profiles pr ON pr.account_id = l.account_id WHERE l.entry_id=$1 ORDER BY pr.name`, [req.params.id]);
  res.json({ people: r.rows });
});

// ---------- comentários ----------
// Só quem segue o atleta (ou o próprio atleta) pode comentar na postagem.
app.get('/api/posts/:id/comments', auth, async (req, res) => {
  const p = await pool.query('SELECT account_id FROM posts WHERE id=$1 AND status=$2', [req.params.id, 'active']);
  if (!p.rows.length) return res.status(404).json({ error: 'Post não encontrado.' });
  const can = await pool.query('SELECT 1 FROM follows WHERE follower_id=$1 AND followed_id=$2', [req.user.id, p.rows[0].account_id]);
  const canComment = can.rows.length > 0 || String(p.rows[0].account_id) === String(req.user.id);
  const r = await pool.query(
    `SELECT c.*, pr.name, pr.nickname, pr.photo_data FROM comments c
     JOIN profiles pr ON pr.account_id = c.account_id WHERE c.post_id=$1 ORDER BY c.created_at ASC`, [req.params.id]);
  res.json({ comments: r.rows.map(c => ({ ...c, can_delete: String(c.account_id) === String(req.user.id) || String(p.rows[0].account_id) === String(req.user.id) })), can_comment: canComment });
});
app.post('/api/posts/:id/comments', auth, async (req, res) => {
  const text = String(req.body.text || '').trim();
  if (!text) return res.status(400).json({ error: 'Escreva o comentário.' });
  if (text.length > 500) return res.status(400).json({ error: 'Comentário muito longo (máx. 500 caracteres).' });
  const p = await pool.query('SELECT account_id FROM posts WHERE id=$1 AND status=$2', [req.params.id, 'active']);
  if (!p.rows.length) return res.status(404).json({ error: 'Post não encontrado.' });
  const can = await pool.query('SELECT 1 FROM follows WHERE follower_id=$1 AND followed_id=$2', [req.user.id, p.rows[0].account_id]);
  if (!can.rows.length && String(p.rows[0].account_id) !== String(req.user.id))
    return res.status(403).json({ error: 'Só quem segue o atleta pode comentar.' });
  const r = await pool.query('INSERT INTO comments (post_id, account_id, text) VALUES ($1,$2,$3) RETURNING id', [req.params.id, req.user.id, text]);
  await notify(p.rows[0].account_id, req.user.id, 'comment', req.params.id, null, text.slice(0, 80));
  
  res.json({ ok: true, id: r.rows[0].id });
});
app.delete('/api/comments/:id', auth, async (req, res) => {
  const c = await pool.query('SELECT c.*, p.account_id AS post_owner FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.id=$1', [req.params.id]);
  if (!c.rows.length) return res.status(404).json({ error: 'Comentário não encontrado.' });
  if (String(c.rows[0].account_id) !== String(req.user.id) && String(c.rows[0].post_owner) !== String(req.user.id))
    return res.status(403).json({ error: 'Você não pode excluir este comentário.' });
  await pool.query('DELETE FROM comments WHERE id=$1', [req.params.id]);
  res.json({ ok: true });
});

// Excluir post: o dono, ou um moderador (ex.: apagar um post oficial
// publicado por engano). Some do feed, das estatísticas e do desafio mensal.
app.delete('/api/posts/:id', auth, async (req, res) => {
  const p = req.user.is_moderator
    ? await pool.query('SELECT id FROM posts WHERE id=$1 AND status=$2', [req.params.id, 'active'])
    : await pool.query('SELECT id FROM posts WHERE id=$1 AND account_id=$2 AND status=$3', [req.params.id, req.user.id, 'active']);
  if (!p.rows.length) return res.status(404).json({ error: 'Post não encontrado.' });
  await pool.query("UPDATE posts SET status='removed' WHERE id=$1", [req.params.id]);
  res.json({ ok: true });
});

// ---------- desafio mensal ----------
app.get('/api/challenge/monthly', auth, async (req, res) => {
  const s = await statsFor(req.user.id);
  res.json({ target_rolls: MONTHLY_ROLL_TARGET, minutes_per_roll: 6, rolls: s.rolls_month, minutes: s.rolls_month * 6, progress: Math.min(1, s.rolls_month / MONTHLY_ROLL_TARGET), trainings: s.trainings, mat_minutes: s.mat_minutes, seals: s.seals });
});

// ---------- meta semanal, streak e resumo semanal ----------
// Meta da semana atual (segunda a domingo) com o progresso até agora.
app.get('/api/weekly-goal', auth, async (req, res) => {
  try {
    const g = await pool.query(
      `SELECT id, type, target, to_char(week_start, 'YYYY-MM-DD') AS week_start FROM weekly_goals
       WHERE account_id = $1 AND week_start = date_trunc('week', NOW())::date`,
      [req.user.id]);
    if (!g.rows.length) return res.json({ goal: null, progress: { current: 0, target: null, progress: 0 } });
    const goal = g.rows[0];
    const stats = await weekStats(req.user.id, `date_trunc('week', NOW())`);
    const current = goal.type === 'hours' ? stats.hours : goal.type === 'rolls' ? stats.rolls : stats.days;
    res.json({ goal: { id: goal.id, type: goal.type, target: goal.target, week_start: goal.week_start },
      progress: { current, target: goal.target, progress: Math.min(1, current / goal.target) } });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Criar ou trocar a meta da semana atual (só vale 1 meta por semana).
app.post('/api/weekly-goal', auth, async (req, res) => {
  try {
    const { type, target } = req.body;
    const limits = { hours: 40, rolls: 200, days: 7 };
    if (!limits[type]) return res.status(400).json({ error: 'Tipo de meta inválido (horas, rolas ou dias).' });
    const t = parseInt(target, 10);
    if (!Number.isInteger(t) || t < 1 || t > limits[type])
      return res.status(400).json({ error: `Meta inválida: escolha de 1 a ${limits[type]} ${type === 'hours' ? 'horas' : type === 'rolls' ? 'rolas' : 'dias'} por semana.` });
    const r = await pool.query(
      `INSERT INTO weekly_goals (account_id, week_start, type, target)
       VALUES ($1, date_trunc('week', NOW())::date, $2, $3)
       ON CONFLICT (account_id, week_start) DO UPDATE SET type = EXCLUDED.type, target = EXCLUDED.target
       RETURNING id, type, target, to_char(week_start, 'YYYY-MM-DD') AS week_start`,
      [req.user.id, type, t]);
    res.json({ ok: true, goal: r.rows[0] });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Resumo da ÚLTIMA semana completa (segunda a domingo): horas, rolas, Oss
// recebidos e posição no ranking da academia. Na primeira vez que o usuário
// abre o resumo da semana, o mesmo resumo vai por e-mail (1 vez por semana).
app.get('/api/weekly-summary', auth, async (req, res) => {
  try {
    const wk = (await pool.query(
      `SELECT to_char(date_trunc('week', NOW() - INTERVAL '1 week'), 'YYYY-MM-DD') AS week_start,
              to_char(date_trunc('week', NOW() - INTERVAL '1 week') + INTERVAL '6 days', 'YYYY-MM-DD') AS week_end`)).rows[0];
    const lastWeek = `date_trunc('week', NOW() - INTERVAL '1 week')`;
    const stats = await weekStats(req.user.id, lastWeek);
    const oss = await pool.query(
      `SELECT COUNT(*)::int AS n FROM post_likes l
       JOIN posts p ON p.id = l.post_id
       WHERE p.account_id = $1 AND p.status = 'active'
         AND date_trunc('week', p.created_at) = ${lastWeek}`,
      [req.user.id]);
    let rankPosition = null, academyMembers = 0;
    const me = await pool.query('SELECT academy, academy_custom FROM profiles WHERE account_id=$1', [req.user.id]);
    if (me.rows.length) {
      const totals = await academyWeekTotals(me.rows[0].academy, me.rows[0].academy_custom, lastWeek);
      academyMembers = totals.length;
      const ranked = totals.filter(t => t.hours > 0)
        .sort((a, b) => b.hours - a.hours || b.rolls - a.rolls || String(a.name).localeCompare(String(b.name), 'pt-BR'));
      const idx = ranked.findIndex(t => String(t.account_id) === String(req.user.id));
      rankPosition = idx >= 0 ? idx + 1 : null;
    }
    const summary = { week_start: wk.week_start, week_end: wk.week_end, hours: stats.hours, rolls: stats.rolls,
      oss_received: oss.rows[0].n, rank_position: rankPosition, academy_members: academyMembers };
    // E-mail do resumo (preguiçoso, best-effort): envia 1 vez por semana e
    // NUNCA quebra a resposta se o envio falhar. Sem RESEND_API_KEY, não envia.
    try {
      if (process.env.RESEND_API_KEY) {
        const already = await pool.query(
          'SELECT 1 FROM weekly_summary_emails WHERE account_id = $1 AND week_start = $2',
          [req.user.id, wk.week_start]);
        if (!already.rows.length) {
          const rankText = rankPosition ? `#${rankPosition} no ranking da sua academia (de ${academyMembers} atletas)` : 'você não treinou nessa semana';
          const text = `Oss! 🥋 Seu resumo da semana no BJJComm (${brDate(wk.week_start)} a ${brDate(wk.week_end)}):\n\n` +
            `• Horas de treino: ${stats.hours}h\n` +
            `• Rolas: ${stats.rolls}\n` +
            `• Oss recebidos: ${oss.rows[0].n}\n` +
            `• Posição no ranking da academia: ${rankText}\n\n` +
            `Bora treinar essa semana! Oss!`;
          const sent = await sendEmail(req.user.email, 'Seu resumo da semana no BJJComm', text);
          if (sent.delivered) {
            await pool.query('INSERT INTO weekly_summary_emails (account_id, week_start) VALUES ($1,$2) ON CONFLICT DO NOTHING',
              [req.user.id, wk.week_start]);
          }
        }
      }
    } catch (e) { console.error('Resumo semanal: não foi possível enviar o e-mail:', e.message); }
    res.json(summary);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ---------- desafios semanais ----------
app.get('/api/challenges', auth, async (req, res) => {
  const ch = await pool.query("SELECT * FROM challenges WHERE is_active = TRUE AND (starts_at IS NULL OR starts_at <= NOW()) ORDER BY id DESC");
  const out = [];
  for (const c of ch.rows) {
    const e = await pool.query(
      `SELECT e.*, pr.name, pr.nickname, pr.photo_data,
              (SELECT COUNT(*)::int FROM entry_likes l WHERE l.entry_id = e.id) AS oss_count,
              EXISTS(SELECT 1 FROM entry_likes l WHERE l.entry_id = e.id AND l.account_id = $2) AS oss_by_me
       FROM challenge_entries e JOIN profiles pr ON pr.account_id = e.account_id
       WHERE e.challenge_id = $1 AND e.status='active' ORDER BY oss_count DESC, e.created_at ASC`, [c.id, req.user.id]);
    out.push({ ...c, entries: e.rows.map(row => ({ ...row, video_data: row.video_data ? '/api/media/entry/' + row.id + '/video' : null })) });
  }
  res.json({ challenges: out });
});
app.post('/api/challenges/:id/entries', auth, async (req, res) => {
  const { video_data, title } = req.body;
  if (!video_data) return res.status(400).json({ error: 'Vídeo do desafio é obrigatório. Vídeo só nos desafios da semana.' });
  const r = await pool.query('INSERT INTO challenge_entries (challenge_id, account_id, video_data, title) VALUES ($1,$2,$3,$4) RETURNING id',
    [req.params.id, req.user.id, video_data, title || null]);
  res.json({ ok: true, id: r.rows[0].id });
});
app.post('/api/challenge-entries/:id/oss', auth, async (req, res) => {
  const has = await pool.query('SELECT 1 FROM entry_likes WHERE account_id=$1 AND entry_id=$2', [req.user.id, req.params.id]);
  if (has.rows.length) await pool.query('DELETE FROM entry_likes WHERE account_id=$1 AND entry_id=$2', [req.user.id, req.params.id]);
  else { await pool.query('INSERT INTO entry_likes (account_id, entry_id) VALUES ($1,$2)', [req.user.id, req.params.id]);
    const e0 = await pool.query('SELECT account_id FROM challenge_entries WHERE id=$1', [req.params.id]);
    if (e0.rows.length) await notify(e0.rows[0].account_id, req.user.id, 'oss_entry', null, req.params.id, null);
  }
  const n = await pool.query('SELECT COUNT(*)::int AS n FROM entry_likes WHERE entry_id=$1', [req.params.id]);
  res.json({ ok: true, oss_count: n.rows[0].n, oss_by_me: !has.rows.length });
});

// ---------- troféus (semanal da comunidade + mensal) ----------
// Progresso do desafio mensal do mês (horas de treino postadas).
app.get('/api/challenge/monthly-hours', auth, async (req, res) => {
  const mc = await pool.query(
    `SELECT * FROM monthly_challenges WHERE year = EXTRACT(YEAR FROM NOW())::int AND month = EXTRACT(MONTH FROM NOW())::int`);
  if (!mc.rows.length) return res.json({ challenge: null });
  const mins = await pool.query(
    `SELECT COALESCE(SUM(duration_minutes),0)::int AS mins FROM posts
     WHERE account_id = $1 AND status = 'active' AND kind = 'training'
     AND date_trunc('month', created_at) = date_trunc('month', NOW())`, [req.user.id]);
  const m = mins.rows[0].mins, t = mc.rows[0].target_minutes;
  res.json({ challenge: { title: mc.rows[0].title, target_minutes: t, month_name: MONTH_NAMES_PT[mc.rows[0].month - 1], description: mc.rows[0].description },
    minutes: m, progress: Math.min(1, m / t), completed: m >= t });
});
// Troféus aguardando a decisão do ganhador (postar no feed ou não).
app.get('/api/trophies/pending', auth, async (req, res) => {
  await checkTrophies(req.user.id);
  const r = await pool.query(
    `SELECT t.*, c.title AS challenge_title,
            (SELECT title FROM monthly_challenges mc WHERE mc.year = t.year AND mc.month = t.month) AS monthly_title
     FROM trophies t LEFT JOIN challenges c ON c.id = t.challenge_id
     WHERE t.account_id = $1 AND t.posted IS NULL ORDER BY t.awarded_at DESC`, [req.user.id]);
  // O título do troféu de rolas não vem da tabela de desafios de horas.
  res.json({ trophies: r.rows.map(t => ({ ...t, monthly_title: t.kind === 'rolls' ? 'Desafio mensal de rolas' : t.monthly_title, month_name: t.month ? MONTH_NAMES_PT[t.month - 1] : null })) });
});
// "Sim, postar no meu feed": cria a postagem padrão do troféu.
app.post('/api/trophies/:id/post', auth, async (req, res) => {
  const t = await pool.query('SELECT * FROM trophies WHERE id=$1 AND account_id=$2 AND posted IS NULL', [req.params.id, req.user.id]);
  if (!t.rows.length) return res.status(404).json({ error: 'Troféu não encontrado ou já decidido.' });
  const tr = t.rows[0];
  let note, video = null;
  if (tr.kind === 'weekly') {
    const e = await pool.query('SELECT video_data FROM challenge_entries WHERE id=$1', [tr.entry_id]);
    video = e.rows[0] ? e.rows[0].video_data : null;
    note = `🏆 MELHOR RASPAGEM DA COMUNIDADE ${String(tr.academy || '').toUpperCase()} — Troféu da Comunidade!`;
  } else {
    note = `🏆 DESAFIO DE ${String(MONTH_NAMES_PT[(tr.month || 1) - 1]).toUpperCase()} CONCLUÍDO COM SUCESSO!`;
  }
  const p = await pool.query(
    "INSERT INTO posts (account_id, kind, video_data, note, rolls, minutes_per_roll, duration_minutes, gi) VALUES ($1,'trophy',$2,$3,0,0,0,'Gi') RETURNING id",
    [req.user.id, video, note]);
  await pool.query('UPDATE trophies SET posted = TRUE, post_id = $1 WHERE id = $2', [p.rows[0].id, tr.id]);
  res.json({ ok: true, post_id: p.rows[0].id });
});
// "Não, obrigado": dispensa o aviso sem postar.
app.post('/api/trophies/:id/dismiss', auth, async (req, res) => {
  await pool.query('UPDATE trophies SET posted = FALSE WHERE id=$1 AND account_id=$2 AND posted IS NULL', [req.params.id, req.user.id]);
  res.json({ ok: true });
});

// ---------- desafios em grupo, ranking global e mapa de academias ----------
// Criar um desafio em grupo para o mês atual (o criador já entra como membro).
app.post('/api/group-challenges', auth, async (req, res) => {
  try {
    const { title, target_type, target_value } = req.body;
    if (!title || !String(title).trim()) return res.status(400).json({ error: 'Informe o título do desafio.' });
    const limits = { hours: 500, rolls: 5000 };
    if (!limits[target_type]) return res.status(400).json({ error: 'Tipo de meta inválido (horas ou rolas).' });
    const value = parseInt(target_value, 10);
    if (!Number.isInteger(value) || value < 1 || value > limits[target_type])
      return res.status(400).json({ error: `Meta inválida: escolha de 1 a ${limits[target_type]} ${target_type === 'hours' ? 'horas' : 'rolas'}.` });
    const r = await pool.query(
      `INSERT INTO group_challenges (title, target_type, target_value, period_year, period_month, created_by)
       VALUES ($1, $2, $3, EXTRACT(YEAR FROM NOW())::int, EXTRACT(MONTH FROM NOW())::int, $4) RETURNING id`,
      [String(title).trim(), target_type, value, req.user.id]);
    await pool.query('INSERT INTO group_challenge_members (challenge_id, account_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',
      [r.rows[0].id, req.user.id]);
    res.json({ ok: true, id: r.rows[0].id });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Desafios em grupo do mês atual, com o total somado dos membros no mês.
app.get('/api/group-challenges', auth, async (req, res) => {
  try {
    const ch = await pool.query(
      `SELECT gc.*,
              (SELECT COUNT(*)::int FROM group_challenge_members m WHERE m.challenge_id = gc.id) AS members_count,
              EXISTS(SELECT 1 FROM group_challenge_members m WHERE m.challenge_id = gc.id AND m.account_id = $1) AS joined_by_me
       FROM group_challenges gc
       WHERE gc.period_year = EXTRACT(YEAR FROM NOW())::int AND gc.period_month = EXTRACT(MONTH FROM NOW())::int
       ORDER BY gc.created_at DESC`,
      [req.user.id]);
    const out = [];
    for (const c of ch.rows) {
      const totals = await pool.query(
        `SELECT COALESCE(SUM(p.duration_minutes),0)::float / 60 AS hours,
                COALESCE(SUM(p.rolls),0)::int AS rolls
         FROM posts p
         WHERE p.account_id IN (SELECT account_id FROM group_challenge_members WHERE challenge_id = $1)
           AND p.status = 'active' AND p.kind = 'training'
           AND date_trunc('month', p.created_at) = date_trunc('month', NOW())`,
        [c.id]);
      const members = await pool.query(
        `SELECT pr.account_id, pr.name, pr.nickname FROM group_challenge_members m
         JOIN profiles pr ON pr.account_id = m.account_id
         WHERE m.challenge_id = $1 ORDER BY m.created_at ASC LIMIT 20`,
        [c.id]);
      const total = c.target_type === 'hours' ? Math.round(totals.rows[0].hours * 10) / 10 : totals.rows[0].rolls;
      out.push({ id: c.id, title: c.title, target_type: c.target_type, target_value: c.target_value,
        members_count: c.members_count, total, progress: Math.min(1, total / c.target_value),
        joined_by_me: c.joined_by_me, members: members.rows });
    }
    res.json({ challenges: out });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/group-challenges/:id/join', auth, async (req, res) => {
  try {
    const c = await pool.query('SELECT id FROM group_challenges WHERE id=$1', [req.params.id]);
    if (!c.rows.length) return res.status(404).json({ error: 'Desafio não encontrado.' });
    await pool.query('INSERT INTO group_challenge_members (challenge_id, account_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',
      [req.params.id, req.user.id]);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/group-challenges/:id/leave', auth, async (req, res) => {
  try {
    const c = await pool.query('SELECT id FROM group_challenges WHERE id=$1', [req.params.id]);
    if (!c.rows.length) return res.status(404).json({ error: 'Desafio não encontrado.' });
    await pool.query('DELETE FROM group_challenge_members WHERE challenge_id=$1 AND account_id=$2',
      [req.params.id, req.user.id]);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Ranking global do mês atual por rolas, com filtro opcional por faixa e categoria.
// A categoria é calculada da data de nascimento com o mesmo mapeamento do
// categoryFromAge (Juvenil até 17, Adulto 18-29, Master 1 30-35, Master 2 36-40,
// Master 3 41-45, Master 4 46-50, Master 5 51-55, Master 6 56+).
app.get('/api/rankings/global', auth, async (req, res) => {
  try {
    const belt = req.query.belt ? String(req.query.belt) : null;
    const category = req.query.category ? String(req.query.category) : null;
    const r = await pool.query(
      `SELECT account_id, name, nickname, photo_data, belt, belt_degree, category, academy, rolls FROM (
         SELECT pr.account_id, pr.name, pr.nickname, pr.photo_data, pr.belt, pr.belt_degree,
                CASE
                  WHEN EXTRACT(YEAR FROM AGE(pr.birthdate)) <= 17 THEN 'Juvenil'
                  WHEN EXTRACT(YEAR FROM AGE(pr.birthdate)) <= 29 THEN 'Adulto'
                  WHEN EXTRACT(YEAR FROM AGE(pr.birthdate)) <= 35 THEN 'Master 1'
                  WHEN EXTRACT(YEAR FROM AGE(pr.birthdate)) <= 40 THEN 'Master 2'
                  WHEN EXTRACT(YEAR FROM AGE(pr.birthdate)) <= 45 THEN 'Master 3'
                  WHEN EXTRACT(YEAR FROM AGE(pr.birthdate)) <= 50 THEN 'Master 4'
                  WHEN EXTRACT(YEAR FROM AGE(pr.birthdate)) <= 55 THEN 'Master 5'
                  ELSE 'Master 6'
                END AS category,
                CASE WHEN pr.academy = 'Outra academia...' THEN pr.academy_custom ELSE pr.academy END AS academy,
                COALESCE(SUM(p.rolls),0)::int AS rolls
         FROM profiles pr
         JOIN posts p ON p.account_id = pr.account_id
           AND p.status = 'active' AND p.kind = 'training'
           AND date_trunc('month', p.created_at) = date_trunc('month', NOW())
         WHERE ($1::text IS NULL OR pr.belt = $1)
         GROUP BY pr.account_id, pr.name, pr.nickname, pr.photo_data, pr.belt, pr.belt_degree, pr.birthdate, pr.academy, pr.academy_custom
       ) t
       WHERE ($2::text IS NULL OR t.category = $2) AND t.rolls > 0
       ORDER BY t.rolls DESC, t.name ASC
       LIMIT 10`,
      [belt, category]);
    res.json({ ranking: r.rows });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Mapa de academias (v1, sem geocodificação e sem mapa interativo): agrupa os
// atletas por estado, cidade e academia, com a contagem de membros de cada uma.
// Quando houver geocodificação, esta rota passa a devolver coordenadas.
app.get('/api/academies/map', auth, async (req, res) => {
  try {
    // Estado/cidade são texto livre no perfil, então o mesmo lugar aparece
    // duplicado ("Sergipe", "sergipe", "Sergipe "…). Agrupa por estado/cidade
    // normalizados (sem espaços, sem diferença de maiúscula/minúscula) e
    // mostra o nome arrumado, para cada academia aparecer uma só vez.
    const r = await pool.query(
      `SELECT state, city, academy, members FROM (
         SELECT INITCAP(LOWER(TRIM(pr.state))) AS state,
                INITCAP(LOWER(TRIM(pr.city))) AS city,
                MIN(TRIM(CASE WHEN pr.academy = 'Outra academia...' THEN pr.academy_custom ELSE pr.academy END)) AS academy,
                COUNT(*)::int AS members
         FROM profiles pr
         WHERE pr.state IS NOT NULL AND pr.city IS NOT NULL
         GROUP BY INITCAP(LOWER(TRIM(pr.state))), INITCAP(LOWER(TRIM(pr.city))),
                  UPPER(TRIM(CASE WHEN pr.academy = 'Outra academia...' THEN pr.academy_custom ELSE pr.academy END))
       ) t WHERE t.academy IS NOT NULL
       ORDER BY state ASC, city ASC, members DESC`);
    res.json({ academies: r.rows });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ---------- denúncias e moderação ----------
app.post('/api/posts/:id/report', auth, async (req, res) => {
  const { reason, details } = req.body;
  if (!REPORT_REASONS.includes(reason)) return res.status(400).json({ error: 'Motivo inválido.', reasons: REPORT_REASONS });
  const p = await pool.query('SELECT account_id FROM posts WHERE id=$1 AND status=$2', [req.params.id, 'active']);
  if (!p.rows.length) return res.status(404).json({ error: 'Post não encontrado.' });
  if (String(p.rows[0].account_id) === String(req.user.id)) return res.status(400).json({ error: 'Você não pode denunciar a sua própria publicação.' });
  await pool.query('INSERT INTO reports (post_id, reporter_id, reason, details) VALUES ($1,$2,$3,$4)', [req.params.id, req.user.id, reason, details || null]);
  res.json({ ok: true, message: 'Denúncia enviada para a moderação.' });
});

app.get('/api/moderation/stats', auth, requireModerator, async (req, res) => {
  const acc = (await pool.query(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE confirmed)::int AS confirmed,
      COUNT(*) FILTER (WHERE (created_at AT TIME ZONE 'America/Sao_Paulo')::date = (NOW() AT TIME ZONE 'America/Sao_Paulo')::date - 1)::int AS new_yesterday,
          COUNT(*) FILTER (WHERE (created_at AT TIME ZONE 'America/Sao_Paulo')::date = (NOW() AT TIME ZONE 'America/Sao_Paulo')::date)::int AS new_today
              FROM accounts WHERE email <> '${OFFICIAL_EMAIL}'`)).rows[0];
  const prof = (await pool.query(`SELECT COUNT(*)::int AS n FROM profiles WHERE official IS NOT TRUE`)).rows[0];
  const posts = (await pool.query(`SELECT COUNT(*)::int AS trainings, COALESCE(SUM(CASE WHEN date_trunc('month', created_at) = date_trunc('month', NOW()) THEN rolls ELSE 0 END),0)::int AS rolls_month FROM posts WHERE status='active' AND kind <> 'official'`)).rows[0];
  const vids = (await pool.query(`SELECT COUNT(*)::int AS n FROM challenge_entries WHERE status='active'`)).rows[0];
  const reps = (await pool.query('SELECT COUNT(*)::int AS n FROM reports')).rows[0];
  const usage = (await pool.query(`
    WITH real_accounts AS (
      SELECT id FROM accounts
      WHERE LOWER(email) NOT IN ('teste.muso@bjjcomm.com.br', 'teste.codigo@bjjcomm.com.br', '${OFFICIAL_EMAIL}')
    ), trainings AS (
      SELECT p.id, p.account_id, p.created_at
      FROM posts p JOIN real_accounts a ON a.id = p.account_id
      WHERE p.kind = 'training' AND p.status = 'active'
    ), recent_trainings AS (
      SELECT * FROM trainings WHERE created_at >= NOW() - INTERVAL '7 days'
    )
    SELECT
      (SELECT COUNT(*)::int FROM trainings
       WHERE (created_at AT TIME ZONE 'America/Sao_Paulo')::date = (NOW() AT TIME ZONE 'America/Sao_Paulo')::date - 1) AS trainings_yesterday,
      (SELECT COUNT(*)::int FROM recent_trainings) AS trainings_7d,
      (SELECT COUNT(*)::int FROM (
        SELECT account_id FROM recent_trainings
        UNION SELECT e.account_id FROM challenge_entries e JOIN real_accounts a ON a.id = e.account_id
              WHERE e.status = 'active' AND e.created_at >= NOW() - INTERVAL '7 days'
        UNION SELECT c.account_id FROM comments c JOIN real_accounts a ON a.id = c.account_id
              WHERE c.created_at >= NOW() - INTERVAL '7 days'
        UNION SELECT l.account_id FROM post_likes l JOIN real_accounts a ON a.id = l.account_id
              WHERE l.created_at >= NOW() - INTERVAL '7 days'
        UNION SELECT l.account_id FROM entry_likes l JOIN real_accounts a ON a.id = l.account_id
              WHERE l.created_at >= NOW() - INTERVAL '7 days'
        UNION SELECT f.follower_id FROM follows f JOIN real_accounts a ON a.id = f.follower_id
              WHERE f.created_at >= NOW() - INTERVAL '7 days'
                AND NOT EXISTS (SELECT 1 FROM profiles op WHERE op.account_id = f.followed_id AND op.official)
      ) active) AS active_users_7d,
      (SELECT COUNT(DISTINCT NULLIF(TRIM(CASE WHEN pr.academy = 'Outra academia...' THEN pr.academy_custom ELSE pr.academy END), ''))::int
       FROM recent_trainings p JOIN profiles pr ON pr.account_id = p.account_id) AS active_academies_7d,
      (SELECT COUNT(*)::int FROM accounts a
       WHERE NOT EXISTS (SELECT 1 FROM profiles pr WHERE pr.account_id = a.id)) AS incomplete_profiles`)).rows[0];
  res.json({ accounts: acc.total, confirmed: acc.confirmed, profiles: prof.n, trainings: posts.trainings, rolls_month: posts.rolls_month, videos: vids.n, reports: reps.n, new_accounts_yesterday: acc.new_yesterday, new_accounts_today: acc.new_today, trainings_yesterday: usage.trainings_yesterday, trainings_7d: usage.trainings_7d, active_users_7d: usage.active_users_7d, active_academies_7d: usage.active_academies_7d, incomplete_profiles: usage.incomplete_profiles });
});
app.get('/api/moderation/queue', auth, requireModerator, async (req, res) => {
  const r = await pool.query(
    `SELECT p.*, pr.name, pr.nickname, pr.academy,
            (SELECT COUNT(*)::int FROM reports x WHERE x.post_id = p.id) AS report_count,
            (SELECT json_agg(json_build_object('reason', x.reason, 'details', x.details, 'reporter', (SELECT name FROM profiles WHERE account_id = x.reporter_id), 'created_at', x.created_at)) FROM reports x WHERE x.post_id = p.id) AS reports
     FROM posts p JOIN profiles pr ON pr.account_id = p.account_id
     WHERE p.id IN (SELECT post_id FROM reports) AND p.status IN ('active','hidden')
     ORDER BY report_count DESC`);
  res.json({ queue: r.rows });
});
// Publicar como o perfil oficial do BJJComm: só moderador (Pedro/Michelle).
// O post entra no Tatame de todo mundo (todos seguem o oficial) e na
// Comunidade de todas as academias.
app.post('/api/moderation/official-posts', auth, requireModerator, async (req, res) => {
  try {
    const note = String(req.body.note || '').trim();
    if (!note) return res.status(400).json({ error: 'Escreva o texto do post oficial.' });
    if (note.length > 1000) return res.status(400).json({ error: 'Texto muito longo (máx. 1000 caracteres).' });
    const photo = req.body.photo_data || null;
    if (photo && !String(photo).startsWith('data:image/')) return res.status(400).json({ error: 'Arquivo de foto inválido.' });
    const video = req.body.video_data || null;
    if (video && !String(video).startsWith('data:video/')) return res.status(400).json({ error: 'Arquivo de vídeo inválido.' });
    if (photo && video) return res.status(400).json({ error: 'Envie foto OU vídeo, não os dois.' });
    const oid = await officialAccountId();
    if (!oid) return res.status(500).json({ error: 'Perfil oficial ainda não foi criado.' });
    const r = await pool.query(
      `INSERT INTO posts (account_id, photo_data, video_data, note, rolls, minutes_per_roll, duration_minutes, kind)
       VALUES ($1,$2,$3,$4,0,6,0,'official') RETURNING id`,
      [oid, photo, video, note]);
    res.json({ ok: true, id: r.rows[0].id });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/moderation/add', auth, requireModerator, async (req, res) => {
  const em = String(req.body.email || '').toLowerCase().trim();
  if (!em) return res.status(400).json({ error: 'Informe o e-mail.' });
  const u = await pool.query('UPDATE accounts SET is_moderator = TRUE WHERE email=$1 RETURNING id, email', [em]);
  if (!u.rows.length) {
    await pool.query('INSERT INTO pending_moderators (email) VALUES ($1) ON CONFLICT DO NOTHING', [em]);
    return res.json({ ok: true, message: 'E-mail anotado como moderador pendente. Quando essa pessoa criar a conta com esse e-mail, ela já vira moderadora.' });
  }
  res.json({ ok: true, message: `${em} agora é moderador(a).` });
});
// Selo de professor verificado: o moderador marca (ou desmarca) o atleta.
app.post('/api/moderation/athletes/:id/verify', auth, requireModerator, async (req, res) => {
  try {
    const verified = req.body.verified === true;
    const r = await pool.query('UPDATE profiles SET verified = $1 WHERE account_id = $2 RETURNING verified', [verified, req.params.id]);
    if (!r.rows.length) return res.status(404).json({ error: 'Atleta não encontrado.' });
    res.json({ ok: true, verified: r.rows[0].verified });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/moderation/posts/:id/hide', auth, requireModerator, async (req, res) => {
  await pool.query("UPDATE posts SET status='hidden' WHERE id=$1", [req.params.id]); res.json({ ok: true });
});
app.post('/api/moderation/posts/:id/unhide', auth, requireModerator, async (req, res) => {
  await pool.query("UPDATE posts SET status='active' WHERE id=$1", [req.params.id]); res.json({ ok: true });
});
app.post('/api/moderation/posts/:id/remove', auth, requireModerator, async (req, res) => {
  await pool.query("UPDATE posts SET status='removed' WHERE id=$1", [req.params.id]); res.json({ ok: true });
});

// Solicitações de academia nova: o moderador vê a fila, aprova (a academia
// entra na lista para todo mundo escolher) ou rejeita.
app.get('/api/moderation/academy-requests', auth, requireModerator, async (req, res) => {
  const r = await pool.query(
    `SELECT ar.*, pr.name AS requester_name FROM academy_requests ar
     LEFT JOIN profiles pr ON pr.account_id = ar.account_id
     WHERE ar.status='pending' ORDER BY ar.created_at DESC`);
  res.json({ requests: r.rows });
});
app.post('/api/moderation/academy-requests/:id/approve', auth, requireModerator, async (req, res) => {
  const r = await pool.query(`SELECT * FROM academy_requests WHERE id=$1 AND status='pending'`, [req.params.id]);
  if (!r.rows.length) return res.status(404).json({ error: 'Solicitação não encontrada.' });
  await pool.query('INSERT INTO academies (name) VALUES ($1) ON CONFLICT DO NOTHING', [r.rows[0].name]);
  await pool.query(`UPDATE academy_requests SET status='approved' WHERE id=$1`, [req.params.id]);
  res.json({ ok: true });
});
app.post('/api/moderation/academy-requests/:id/reject', auth, requireModerator, async (req, res) => {
  await pool.query(`UPDATE academy_requests SET status='rejected' WHERE id=$1 AND status='pending'`, [req.params.id]);
  res.json({ ok: true });
});

// ---------- SPA fallback ----------
// Página pública da Política de Privacidade (o Google exige o link para
// publicar o login com Google; as lojas de aplicativo também vão pedir).
// ---------- mídia (foto/vídeo) fora do feed ----------
// O feed manda só o endereço da foto/vídeo; o arquivo vem separado, com o
// token da sessão na URL (?t=), porque a tag <img>/<video> não manda o
// cabeçalho de login. Assim o feed fica leve mesmo com fotos grandes.
async function mediaAuth(req, res, next) {
  try {
    const t = String(req.query.t || '');
    if (!t) return res.status(401).end();
    const r = await pool.query('SELECT a.id FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.token = $1 AND s.expires_at > NOW()', [t]);
    if (!r.rows.length) return res.status(401).end();
    next();
  } catch { res.status(500).end(); }
}
function sendDataUrl(res, dataUrl) {
  const m = /^data:([^;]+);base64,([\s\S]*)$/.exec(dataUrl || '');
  if (!m) return res.status(404).end();
  res.set('Content-Type', m[1]);
  res.set('Cache-Control', 'private, max-age=86400');
  res.send(Buffer.from(m[2], 'base64'));
}
app.get('/api/media/post/:id/photo', mediaAuth, async (req, res) => {
  try { const r = await pool.query('SELECT photo_data FROM posts WHERE id=$1', [req.params.id]);
    if (!r.rows.length || !r.rows[0].photo_data) return res.status(404).end();
    sendDataUrl(res, r.rows[0].photo_data); } catch { res.status(500).end(); }
});
app.get('/api/media/post/:id/video', mediaAuth, async (req, res) => {
  try { const r = await pool.query('SELECT video_data FROM posts WHERE id=$1', [req.params.id]);
    if (!r.rows.length || !r.rows[0].video_data) return res.status(404).end();
    sendDataUrl(res, r.rows[0].video_data); } catch { res.status(500).end(); }
});
app.get('/api/media/entry/:id/video', mediaAuth, async (req, res) => {
  try { const r = await pool.query('SELECT video_data FROM challenge_entries WHERE id=$1', [req.params.id]);
    if (!r.rows.length || !r.rows[0].video_data) return res.status(404).end();
    sendDataUrl(res, r.rows[0].video_data); } catch { res.status(500).end(); }
});
app.get('/privacidade', (req, res) => res.sendFile(path.join(__dirname, 'public', 'privacidade.html')));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

initDb().then(() => {
  app.listen(PORT, () => console.log(`BJJComm no ar na porta ${PORT}`));
}).catch(e => { console.error('Falha ao iniciar o banco:', e); process.exit(1); });
