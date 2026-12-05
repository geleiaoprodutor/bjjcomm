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
const SESSION_SECRET = process.env.SESSION_SECRET || 'bjjcomm-dev-secret-troque-em-producao'; process.on('unhandledRejection', (err) => { console.error('Erro não tratado:', err); }); /* Um erro numa rota não pode derrubar o app inteiro: registra o erro e o processo continua no ar (antes, um erro de SQL numa rota fazia o Node cair e entrar em loop de reinício, deixando o app fora do ar para todos). */

// ---------- utilidades ----------
const ACADEMIES = [
  'Alliance','AOJ','ARKA','Alan Martins Escola de Jiu-Jitsu','Atos',
  'Braz Brothers Escola de Jiu-Jitsu','Brazilian Top Team','C.T. Boneco Team',
  'Caio Terra Association','Carlson Gracie','Centro de Lutas Bispo',
  'Centro de Treinamento Jeferson Vinícius','CFC - Camilo Fight Center','CheckMat',
  'CT Igor Bezerra Jiu-Jitsu','CT Luna BJJ','De La Riva','DreamArt',
  'Escola de Jiu-Jitsu Hygor Peixoto','Escola de Jiu-Jitsu Prof. Eduardo Gordin',
  'Fit Combat Association','Fratres','GMA / Two Brothers Jiu-Jitsu','Gracie Barra',
  'GFTeam','Kaju Jiu-Jitsu','Kactus Escola de Jiu-Jitsu','LB Team Jiu-Jitsu',
  'LV Team - Sergipe','Marx Engel Team','Natural Kombat','Nova União',
  'Sobral Jiu-Jitsu','Team Ivan Lima','Team Salles BJJ'
].sort((a, b) => a.localeCompare(b, 'pt-BR'));
const REPORT_REASONS = ['conteúdo impróprio/nudez','besteira/fora do tema','propaganda/divulgação','spam','outro'];
const MONTHLY_ROLL_TARGET = 36;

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
function norm(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
async function initDb() {
  const schemaPath = path.join(__dirname, 'schema.sql');
  if (fs.existsSync(schemaPath)) await pool.query(fs.readFileSync(schemaPath, 'utf8'));
  // Colunas novas no perfil (frase + localização): criadas sem apagar os perfis que já existem.
  await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS bio TEXT`);
  await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS country TEXT`);
  await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS state TEXT`);
  await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS city TEXT`);
  // Troféus: posts de troféu (com vídeo do desafio, quando houver) e fim da semana do desafio.
  await pool.query(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS video_data TEXT`);
  await pool.query(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'training'`);
  await pool.query(`ALTER TABLE challenges ADD COLUMN IF NOT EXISTS ends_at TIMESTAMPTZ`);
  // Desafio sem fim marcado termina no domingo da semana em que foi criado.
  await pool.query(`UPDATE challenges SET ends_at = (date_trunc('week', created_at) + INTERVAL '6 days 23 hours 59 minutes') WHERE ends_at IS NULL`);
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
    bio: p.bio, country: p.country, state: p.state, city: p.city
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
  return { trainings: r.rows[0].trainings, mat_minutes: r.rows[0].mat_minutes, rolls_month: r.rows[0].rolls_month, seals: seals.rows[0].seals || 0, trophies: trophies.rows[0].n };
}
async function postsWithMeta(accountId, whereSql, params) {
  const r = await pool.query(
    `SELECT p.id, p.account_id, p.photo_data AS post_photo_data, p.video_data, p.kind, p.note, p.rolls, p.minutes_per_roll, p.duration_minutes, p.start_time, p.gi, p.status, p.created_at, pr.name, pr.nickname, pr.birthdate, pr.belt, pr.belt_degree, pr.academy, pr.academy_custom, pr.professor, pr.photo_data,
            (SELECT COUNT(*)::int FROM post_likes l WHERE l.post_id = p.id) AS oss_count,
            EXISTS(SELECT 1 FROM post_likes l WHERE l.post_id = p.id AND l.account_id = $1) AS oss_by_me,
            (SELECT COUNT(*)::int FROM comments c WHERE c.post_id = p.id) AS comment_count,
            (EXISTS(SELECT 1 FROM follows f WHERE f.follower_id = $1 AND f.followed_id = p.account_id) OR p.account_id = $1) AS can_comment, 
            (EXISTS(SELECT 1 FROM follows f WHERE f.follower_id = $1 AND f.followed_id = p.account_id)) AS following
     FROM posts p JOIN profiles pr ON pr.account_id = p.account_id
     WHERE p.status = 'active' ${whereSql}
     ORDER BY p.created_at DESC LIMIT 100`, params);
  return r.rows.map(row => ({
    id: row.id, account_id: row.account_id, photo_data: row.post_photo_data, video_data: row.video_data, kind: row.kind, note: row.note,
    rolls: row.rolls, minutes_per_roll: row.minutes_per_roll,
    total_roll_minutes: row.rolls * row.minutes_per_roll,
    duration_minutes: row.duration_minutes, start_time: row.start_time, gi: row.gi,
    created_at: row.created_at, oss_count: row.oss_count, oss_by_me: row.oss_by_me,
    comment_count: row.comment_count, can_comment: row.can_comment, following: row.following,
    athlete: publicProfileRow(row)
  }));
}
async function sendEmailCode(email, code) {
  // Sem RESEND_API_KEY: NÃO inventa entrega — o código vai para a caixa de teste no app.
  if (!process.env.RESEND_API_KEY) return { delivered: false, test_inbox: true };
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.RESEND_FROM || 'noreply@bjjcomm.com.br', to: email, subject: 'Seu código BJJComm', text: `Seu código de confirmação BJJComm é: ${code}` })
    });
    return { delivered: res.ok, test_inbox: !res.ok };
  } catch { return { delivered: false, test_inbox: true }; }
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
  const p = await pool.query('SELECT * FROM profiles WHERE account_id=$1', [req.user.id]);
  // A data de nascimento e a academia personalizada só vão para o próprio dono do perfil (nunca para outros atletas).
  const prof = p.rows[0] ? { ...publicProfileRow(p.rows[0]), birthdate: p.rows[0].birthdate, academy_custom: p.rows[0].academy_custom } : null;
  res.json({ account: { id: req.user.id, email: req.user.email, is_moderator: req.user.is_moderator }, profile: prof, has_profile: !!p.rows.length });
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
      [req.user.id, name, nickname || null, birthdate, belt, parseInt(belt_degree || 0), academy, academy_custom || null, professor, photo_data || null, bio || null, country || null, state || null, city || null]);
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
    const p = await pool.query('SELECT * FROM profiles WHERE account_id=$1', [req.user.id]);
    res.json({ ok: true, profile: publicProfileRow(p.rows[0]) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/athletes/search', auth, async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ athletes: [] });
  const like = `%${q}%`;
  const r = await pool.query(
    `SELECT p.*, EXISTS(SELECT 1 FROM follows f WHERE f.follower_id = $2 AND f.followed_id = p.account_id) AS following
     FROM profiles p WHERE p.name ILIKE $1 OR p.nickname ILIKE $1 ORDER BY p.name LIMIT 20`,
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
  await pool.query('INSERT INTO follows (follower_id, followed_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [req.user.id, req.params.id]);
  res.json({ ok: true, following: true });
});
app.delete('/api/follow/:id', auth, async (req, res) => {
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
    const { photo_data, note, rolls, minutes_per_roll, duration_minutes, start_time, gi } = req.body;
    if (!photo_data) return res.status(400).json({ error: 'No For You, o post é com foto do treino.' });
    const r = await pool.query(
      'INSERT INTO posts (account_id, photo_data, note, rolls, minutes_per_roll, duration_minutes, start_time, gi) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
      [req.user.id, photo_data, note || null, parseInt(rolls || 0), parseInt(minutes_per_roll || 6), parseInt(duration_minutes || 60), start_time || null, gi || null]);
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
  const posts = await postsWithMeta(req.user.id, 'AND (pr.academy = $2 OR (pr.academy = $3 AND pr.academy_custom = $4))',
    [req.user.id, ac.academy, 'Outra academia...', ac.academy_custom]);
  // Quantas pessoas estão nessa comunidade (só o número, sem listar quem são).
  const mc = await pool.query(
    `SELECT COUNT(*)::int AS n FROM profiles pr WHERE (pr.academy = $1 OR (pr.academy = 'Outra academia...' AND pr.academy_custom = $2))`,
    [ac.academy, ac.academy_custom]);
  // Vídeos do desafio da semana também aparecem aqui, na Comunidade da
  // academia, para captar Oss — o Oss dado aqui é o mesmo do Desafios
  // (mesmo vídeo, mesma contagem, vale para o Troféu da Comunidade).
  const en = await pool.query(
    `SELECT e.*, c.title AS challenge_title, pr.name, pr.nickname, pr.birthdate, pr.belt, pr.belt_degree, pr.academy, pr.academy_custom, pr.professor, pr.photo_data, pr.bio, pr.country, pr.state, pr.city,
            (SELECT COUNT(*)::int FROM entry_likes l WHERE l.entry_id = e.id) AS oss_count,
            EXISTS(SELECT 1 FROM entry_likes l WHERE l.entry_id = e.id AND l.account_id = $1) AS oss_by_me
     FROM challenge_entries e
     JOIN challenges c ON c.id = e.challenge_id AND c.is_active = TRUE
     JOIN profiles pr ON pr.account_id = e.account_id
     WHERE e.status = 'active' AND (pr.academy = $2 OR (pr.academy = 'Outra academia...' AND pr.academy_custom = $3))
     ORDER BY e.created_at DESC`,
    [req.user.id, ac.academy, ac.academy_custom]);
  const entries = en.rows.map(row => ({
    id: row.id, account_id: row.account_id, video_data: row.video_data, title: row.title,
    challenge_title: row.challenge_title, created_at: row.created_at,
    oss_count: row.oss_count, oss_by_me: row.oss_by_me, athlete: publicProfileRow(row)
  }));
  res.json({ posts, entries, member_count: mc.rows[0].n, academy: academyName });
});

app.post('/api/posts/:id/oss', auth, async (req, res) => {
  const p = await pool.query('SELECT id FROM posts WHERE id=$1 AND status=$2', [req.params.id, 'active']);
  if (!p.rows.length) return res.status(404).json({ error: 'Post não encontrado.' });
  const has = await pool.query('SELECT 1 FROM post_likes WHERE account_id=$1 AND post_id=$2', [req.user.id, req.params.id]);
  if (has.rows.length) await pool.query('DELETE FROM post_likes WHERE account_id=$1 AND post_id=$2', [req.user.id, req.params.id]);
  else await pool.query('INSERT INTO post_likes (account_id, post_id) VALUES ($1,$2)', [req.user.id, req.params.id]);
  const n = await pool.query('SELECT COUNT(*)::int AS n FROM post_likes WHERE post_id=$1', [req.params.id]);
  res.json({ ok: true, oss_count: n.rows[0].n, oss_by_me: !has.rows.length });
});

// Quem deu Oss no post (nome, apelido e foto de quem deu).
app.get('/api/posts/:id/oss', auth, async (req, res) => {
  const r = await pool.query(
    `SELECT pr.name, pr.nickname, pr.photo_data FROM post_likes l
     JOIN profiles pr ON pr.account_id = l.account_id WHERE l.post_id=$1 ORDER BY pr.name`, [req.params.id]);
  res.json({ people: r.rows });
});
// Quem deu Oss no vídeo do desafio.
app.get('/api/challenge-entries/:id/oss', auth, async (req, res) => {
  const r = await pool.query(
    `SELECT pr.name, pr.nickname, pr.photo_data FROM entry_likes l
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

// Excluir o próprio post (só o dono; some do feed, das estatísticas e da contagem do desafio mensal).
app.delete('/api/posts/:id', auth, async (req, res) => {
  const p = await pool.query('SELECT id FROM posts WHERE id=$1 AND account_id=$2 AND status=$3', [req.params.id, req.user.id, 'active']);
  if (!p.rows.length) return res.status(404).json({ error: 'Post não encontrado.' });
  await pool.query("UPDATE posts SET status='removed' WHERE id=$1", [req.params.id]);
  res.json({ ok: true });
});

// ---------- desafio mensal ----------
app.get('/api/challenge/monthly', auth, async (req, res) => {
  const s = await statsFor(req.user.id);
  res.json({ target_rolls: MONTHLY_ROLL_TARGET, minutes_per_roll: 6, rolls: s.rolls_month, minutes: s.rolls_month * 6, progress: Math.min(1, s.rolls_month / MONTHLY_ROLL_TARGET), trainings: s.trainings, mat_minutes: s.mat_minutes, seals: s.seals });
});

// ---------- desafios semanais ----------
app.get('/api/challenges', auth, async (req, res) => {
  const ch = await pool.query('SELECT * FROM challenges WHERE is_active = TRUE ORDER BY id DESC');
  const out = [];
  for (const c of ch.rows) {
    const e = await pool.query(
      `SELECT e.*, pr.name, pr.nickname, pr.photo_data,
              (SELECT COUNT(*)::int FROM entry_likes l WHERE l.entry_id = e.id) AS oss_count,
              EXISTS(SELECT 1 FROM entry_likes l WHERE l.entry_id = e.id AND l.account_id = $2) AS oss_by_me
       FROM challenge_entries e JOIN profiles pr ON pr.account_id = e.account_id
       WHERE e.challenge_id = $1 AND e.status='active' ORDER BY oss_count DESC, e.created_at ASC`, [c.id, req.user.id]);
    out.push({ ...c, entries: e.rows });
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
  else await pool.query('INSERT INTO entry_likes (account_id, entry_id) VALUES ($1,$2)', [req.user.id, req.params.id]);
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
  const acc = (await pool.query('SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE confirmed)::int AS confirmed FROM accounts')).rows[0];
  const prof = (await pool.query('SELECT COUNT(*)::int AS n FROM profiles')).rows[0];
  const posts = (await pool.query(`SELECT COUNT(*)::int AS trainings, COALESCE(SUM(CASE WHEN date_trunc('month', created_at) = date_trunc('month', NOW()) THEN rolls ELSE 0 END),0)::int AS rolls_month FROM posts WHERE status='active'`)).rows[0];
  const vids = (await pool.query(`SELECT COUNT(*)::int AS n FROM challenge_entries WHERE status='active'`)).rows[0];
  const reps = (await pool.query('SELECT COUNT(*)::int AS n FROM reports')).rows[0];
  res.json({ accounts: acc.total, confirmed: acc.confirmed, profiles: prof.n, trainings: posts.trainings, rolls_month: posts.rolls_month, videos: vids.n, reports: reps.n });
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
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

initDb().then(() => {
  app.listen(PORT, () => console.log(`BJJComm no ar na porta ${PORT}`));
}).catch(e => { console.error('Falha ao iniciar o banco:', e); process.exit(1); });
