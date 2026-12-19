// BJJComm — frontend (vanilla JS, mobile-first)
let token = localStorage.getItem('bjjcomm_token') || '';
let me = null;
let academies = [];
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(path, opts = {}) {
  const r = await fetch(path, { ...opts, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(opts.headers || {}) } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Erro no servidor.');
  return d;
}
function fileToDataUrl(file) { return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(file); }); }
function mediaUrl(src) { if (!src) return src; return src.startsWith('data:') ? src : src + (src.includes('?') ? '&' : '?') + 't=' + encodeURIComponent(token); }
window.inviteTrainingPartnerWhatsApp = () => {
  try {
    const p = me?.profile || {};
    const name = String(p.name || '').trim();
    const academy = String(p.academy || '').trim();
    const who = name ? `Oss! Aqui é ${name}. ` : 'Oss! ';
    const team = academy ? ` e acompanhar a galera da ${academy}` : ' e acompanhar a comunidade do Jiu-Jitsu';
    const text = `${who}Tô usando o BJJComm pra registrar meus treinos${team}. Entra também pra gente se seguir por lá: ${window.location.origin}/`;
    window.open('https://api.whatsapp.com/send?text=' + encodeURIComponent(text), '_blank');
  } catch (e) { alert('Não consegui abrir o WhatsApp agora. Tente de novo em instantes.'); }
};
// Encolhe a foto do treino antes de enviar (máx. 1280px, JPEG): foto de
// celular pesa vários MB e deixava o feed pesado pra todo mundo.
function photoFileToDataUrl(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const max = 1280; let w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
        if (w > max || h > max) { const k = max / Math.max(w, h); w = Math.round(w * k); h = Math.round(h * k); }
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        resolve(cv.toDataURL('image/jpeg', 0.82));
      } catch { URL.revokeObjectURL(url); fileToDataUrl(file).then(resolve); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); fileToDataUrl(file).then(resolve); };
    img.src = url;
  });
}
function categoryFromBirthdate(bd) {
  if (!bd) return '';
  const b = new Date(bd), n = new Date(); let a = n.getFullYear() - b.getFullYear();
  if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--;
  if (a < 18) return `Juvenil (${a} anos)`;
  if (a <= 29) return `Adulto (${a} anos)`;
  if (a <= 35) return `Master 1 (${a} anos)`;
  if (a <= 40) return `Master 2 (${a} anos)`;
  if (a <= 45) return `Master 3 (${a} anos)`;
  if (a <= 50) return `Master 4 (${a} anos)`;
  if (a <= 55) return `Master 5 (${a} anos)`;
  return `Master 6 (${a} anos)`;
}
function norm(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
const BELT_COLORS = { Branca: '#f2f2f2', Azul: '#2563eb', Roxa: '#7c3aed', Marrom: '#7b4b26', Preta: '#16161a' };
function beltHTML(belt, degree, small) {
  const color = BELT_COLORS[belt] || '#888';
  const isBlack = belt === 'Preta';
  const stripes = Array.from({ length: Math.min(degree || 0, 6) }, () => '<i></i>').join('');
  const label = `Faixa ${belt}${degree ? ' · ' + degree + 'º grau' : ''}`;
  return `<div class="belt${small ? ' belt-sm' : ''}"><div class="belt-bar" style="background:${color}"><span class="tarja${isBlack ? ' red' : ''}">${stripes}</span></div><span class="belt-label">${esc(label)}</span></div>`;
}
function updateBeltPreview() { const el = $('pf-belt-preview'); if (el) el.innerHTML = beltHTML($('pf-belt').value, parseInt($('pf-degree').value || '0', 10)); }
const COUNTRIES = [['Afeganistão','🇦🇫'],['África do Sul','🇿🇦'],['Albânia','🇦🇱'],['Alemanha','🇩🇪'],['Andorra','🇦🇩'],['Angola','🇦🇴'],['Antígua e Barbuda','🇦🇬'],['Arábia Saudita','🇸🇦'],['Argélia','🇩🇿'],['Argentina','🇦🇷'],['Armênia','🇦🇲'],['Austrália','🇦🇺'],['Áustria','🇦🇹'],['Azerbaijão','🇦🇿'],['Bahamas','🇧🇸'],['Bahrein','🇧🇭'],['Bangladesh','🇧🇩'],['Barbados','🇧🇧'],['Bélgica','🇧🇪'],['Belize','🇧🇿'],['Benin','🇧🇯'],['Bielorrússia','🇧🇾'],['Bolívia','🇧🇴'],['Bósnia e Herzegovina','🇧🇦'],['Botsuana','🇧🇼'],['Brasil','🇧🇷'],['Brunei','🇧🇳'],['Bulgária','🇧🇬'],['Burkina Faso','🇧🇫'],['Burundi','🇧🇮'],['Butão','🇧🇹'],['Cabo Verde','🇨🇻'],['Camarões','🇨🇲'],['Camboja','🇰🇭'],['Canadá','🇨🇦'],['Catar','🇶🇦'],['Cazaquistão','🇰🇿'],['Chade','🇹🇩'],['Chile','🇨🇱'],['China','🇨🇳'],['Chipre','🇨🇾'],['Colômbia','🇨🇴'],['Comores','🇰🇲'],['Congo','🇨🇬'],['Coreia do Norte','🇰🇵'],['Coreia do Sul','🇰🇷'],['Costa do Marfim','🇨🇮'],['Costa Rica','🇨🇷'],['Croácia','🇭🇷'],['Cuba','🇨🇺'],['Dinamarca','🇩🇰'],['Djibuti','🇩🇯'],['Dominica','🇩🇲'],['Egito','🇪🇬'],['El Salvador','🇸🇻'],['Emirados Árabes Unidos','🇦🇪'],['Equador','🇪🇨'],['Eritreia','🇪🇷'],['Eslováquia','🇸🇰'],['Eslovênia','🇸🇮'],['Espanha','🇪🇸'],['Estados Unidos','🇺🇸'],['Estônia','🇪🇪'],['Etiópia','🇪🇹'],['Fiji','🇫🇯'],['Filipinas','🇵🇭'],['Finlândia','🇫🇮'],['França','🇫🇷'],['Gabão','🇬🇦'],['Gâmbia','🇬🇲'],['Gana','🇬🇭'],['Geórgia','🇬🇪'],['Granada','🇬🇩'],['Grécia','🇬🇷'],['Guatemala','🇬🇹'],['Guiné','🇬🇳'],['Guiné-Bissau','🇬🇼'],['Guiné Equatorial','🇬🇶'],['Guiana','🇬🇾'],['Haiti','🇭🇹'],['Holanda','🇳🇱'],['Honduras','🇭🇳'],['Hungria','🇭🇺'],['Iêmen','🇾🇪'],['Ilhas Marshall','🇲🇭'],['Ilhas Salomão','🇸🇧'],['Índia','🇮🇳'],['Indonésia','🇮🇩'],['Irã','🇮🇷'],['Iraque','🇮🇶'],['Irlanda','🇮🇪'],['Islândia','🇮🇸'],['Israel','🇮🇱'],['Itália','🇮🇹'],['Jamaica','🇯🇲'],['Japão','🇯🇵'],['Jordânia','🇯🇴'],['Kiribati','🇰🇮'],['Kuwait','🇰🇼'],['Laos','🇱🇦'],['Lesoto','🇱🇸'],['Letônia','🇱🇻'],['Líbano','🇱🇧'],['Libéria','🇱🇷'],['Líbia','🇱🇾'],['Liechtenstein','🇱🇮'],['Lituânia','🇱🇹'],['Luxemburgo','🇱🇺'],['Macedônia do Norte','🇲🇰'],['Madagascar','🇲🇬'],['Malásia','🇲🇾'],['Malauí','🇲🇼'],['Maldivas','🇲🇻'],['Mali','🇲🇱'],['Malta','🇲🇹'],['Marrocos','🇲🇦'],['Maurício','🇲🇺'],['Mauritânia','🇲🇷'],['México','🇲🇽'],['Mianmar','🇲🇲'],['Micronésia','🇫🇲'],['Moçambique','🇲🇿'],['Moldávia','🇲🇩'],['Mônaco','🇲🇨'],['Mongólia','🇲🇳'],['Montenegro','🇲🇪'],['Namíbia','🇳🇦'],['Nauru','🇳🇷'],['Nepal','🇳🇵'],['Nicarágua','🇳🇮'],['Níger','🇳🇪'],['Nigéria','🇳🇬'],['Noruega','🇳🇴'],['Nova Zelândia','🇳🇿'],['Omã','🇴🇲'],['Palau','🇵🇼'],['Palestina','🇵🇸'],['Panamá','🇵🇦'],['Papua-Nova Guiné','🇵🇬'],['Paquistão','🇵🇰'],['Paraguai','🇵🇾'],['Peru','🇵🇪'],['Polônia','🇵🇱'],['Portugal','🇵🇹'],['Quênia','🇰🇪'],['Quirguistão','🇰🇬'],['Reino Unido','🇬🇧'],['República Centro-Africana','🇨🇫'],['República Democrática do Congo','🇨🇩'],['República Dominicana','🇩🇴'],['Romênia','🇷🇴'],['Ruanda','🇷🇼'],['Rússia','🇷🇺'],['Samoa','🇼🇸'],['San Marino','🇸🇲'],['Santa Lúcia','🇱🇨'],['São Cristóvão e Nevis','🇰🇳'],['São Tomé e Príncipe','🇸🇹'],['São Vicente e Granadinas','🇻🇨'],['Senegal','🇸🇳'],['Serra Leoa','🇸🇱'],['Sérvia','🇷🇸'],['Seychelles','🇸🇨'],['Singapura','🇸🇬'],['Síria','🇸🇾'],['Somália','🇸🇴'],['Sri Lanka','🇱🇰'],['Suazilândia','🇸🇿'],['Sudão','🇸🇩'],['Sudão do Sul','🇸🇸'],['Suécia','🇸🇪'],['Suíça','🇨🇭'],['Suriname','🇸🇷'],['Tailândia','🇹🇭'],['Taiwan','🇹🇼'],['Tajiquistão','🇹🇯'],['Tanzânia','🇹🇿'],['Timor-Leste','🇹🇱'],['Togo','🇹🇬'],['Tonga','🇹🇴'],['Trinidad e Tobago','🇹🇹'],['Tunísia','🇹🇳'],['Turcomenistão','🇹🇲'],['Turquia','🇹🇷'],['Tuvalu','🇹🇻'],['Ucrânia','🇺🇦'],['Uganda','🇺🇬'],['Uruguai','🇺🇾'],['Uzbequistão','🇺🇿'],['Vanuatu','🇻🇺'],['Vaticano','🇻🇦'],['Venezuela','🇻🇪'],['Vietnã','🇻🇳'],['Zâmbia','🇿🇲'],['Zimbábue','🇿🇼']];
function countryCode(country) {
  const c = COUNTRIES.find(x => x[0] === country);
  if (!c) return '';
  // O emoji da bandeira são duas letras regionais (🇧🇷 = B + R); vira o código "br".
  return [...c[1]].map(ch => String.fromCharCode(97 + (ch.codePointAt(0) - 0x1F1E6))).join('');
}
function flagImg(country) {
  const code = countryCode(country);
  return code ? `<img class="flag-img" src="https://flagcdn.com/w40/${code}.png" alt="">` : '';
}
function populateCountries() {
  const sel = $('pf-country');
  // Sem a bandeira dentro das opções: no iPhone e no Windows, dentro da caixinha
  // de seleção a bandeira vira as letras "BR". A bandeira aparece do lado, no #pf-country-flag.
  sel.innerHTML = '<option value="">Selecione o país…</option>' + COUNTRIES.map(([n]) => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
}
function updateCountryFlag() { const el = $('pf-country-flag'); if (el) el.innerHTML = flagImg($('pf-country').value); }
function locationHTML(p) {
  const parts = [p.city, p.state].filter(Boolean).map(esc);
  if (p.country) parts.push((flagImg(p.country) ? flagImg(p.country) + ' ' : '') + esc(p.country));
  return parts.join(', ');
}

function renderAcademies(filter = '') {
  const list = academies.filter(a => norm(a).includes(norm(filter)));
  const sel = $('pf-academy');
  const prev = sel.value;
  let html = list.map(a => `<option>${esc(a)}</option>`).join('');
  if (!list.length) html += `<option disabled>Nenhuma academia encontrada — toque em "Outra academia..." abaixo</option>`;
  // "Outra academia..." fica sempre visível no fim: é a saída quando a
  // academia da pessoa não está na lista (ex.: digitou "CT Nova Era" e não
  // achou nada). Antes ela sumia junto com o filtro e o cadastro travava —
  // a lista ficava vazia e não tinha como salvar o perfil.
  html += `<option>Outra academia...</option>`;
  sel.innerHTML = html;
  if ([...sel.options].some(o => o.value === prev)) sel.value = prev;
  $('pf-academy-custom').hidden = sel.value !== 'Outra academia...';
  $('pf-academy-location').hidden = sel.value !== 'Outra academia...';
  // Sugestões embaixo do campo de busca (pedido do Pedro, 2026-12-06): a
  // pessoa digita e as academias que combinam aparecem numa lista suspensa —
  // é só tocar para escolher. A lista antiga (um segundo campo embaixo, que
  // no iPhone abria uma janelinha separada) foi aposentada: o <select>
  // continua existindo escondido, só guardando a escolha.
  const box = $('pf-academy-list');
  if (box) {
    const items = list.map(a => `<div class="academy-item" data-academy="${esc(a)}">${esc(a)}</div>`).join('');
    box.innerHTML = (list.length ? items : '<div class="academy-item academy-none">Nenhuma academia encontrada</div>')
      + '<div class="academy-item academy-other" data-academy="Outra academia...">Outra academia...</div>';
  }
}
async function loadAcademies() {
  try { const d = await api('/api/academies'); academies = d.academies.sort((a, b) => a.localeCompare(b, 'pt-BR')); } catch { academies = []; }
  renderAcademies($('pf-academy-search')?.value || '');
}

function verifiedBadge(p) {
  return p && p.verified ? '<span class="verified-badge" title="Professor verificado">✓</span>' : '';
}
function officialBadge(p) {
  return p && p.official ? '<span class="badge">OFICIAL</span>' : '';
}

function postCard(p, hideFollow) {
  const a = p.athlete;
  const official = !!a.official || p.kind === 'official';
  const canReport = me && p.account_id !== me.account.id && !official;
  return `<article class="card post">
    ${canReport ? `<button class="report" onclick="reportPost(${p.id})">Denunciar</button>` : ''}
    <div class="post-head" onclick="openAthlete(${p.account_id})">
      ${a.photo_data ? `<img class="avatar" src="${a.photo_data}">` : '<div class="avatar"></div>'}
      <div><b>${esc(a.name)}</b>${verifiedBadge(a)}${officialBadge(a)} ${!official && a.nickname ? `“${esc(a.nickname)}”` : ''}<br>
      ${official
        ? '<span class="muted">Perfil oficial · A comunidade do Jiu-Jitsu</span>'
        : `<span class="muted">${esc(a.category)} · ${esc(a.academy)} · Mestre ${esc(a.professor)}</span>
      ${beltHTML(a.belt, a.belt_degree, true)}`}</div>
    </div>
    ${p.photo_data ? `<img class="post-photo" src="${mediaUrl(p.photo_data)}" onclick="zoomPhoto(this.src)">` : ''}
    ${p.video_data ? `<video src="${mediaUrl(p.video_data)}" controls></video>` : ''}
    <p>${p.kind === 'trophy' || official ? `<b>${esc(p.note || '')}</b>` : esc(p.note || '')}</p>
    ${official ? '<button class="btn-whatsapp-invite" onclick="inviteTrainingPartnerWhatsApp()">Chamar minha equipe no WhatsApp</button>' : ''}
    ${p.kind === 'trophy' || official ? '' : `<p><span class="badge">${p.rolls} rolas</span><span class="badge">${p.minutes_per_roll} min/rola</span><span class="badge">Total rolas: ${p.total_roll_minutes} min</span><span class="badge">${p.duration_minutes} min de treino</span></p>`}
    <p class="muted">${!official && p.start_time ? 'Início do treino: ' + new Date(p.start_time).toLocaleString('pt-BR') + ' · ' : ''}Postado em ${new Date(p.created_at).toLocaleString('pt-BR')}</p>
    <button data-oss-post="${p.id}" onclick="ossPost(${p.id}, this)">${p.oss_by_me ? 'Oss! ✓' : 'Oss'} (${p.oss_count})</button>
    ${p.oss_count ? `<button class="link" data-oss-who="post-${p.id}" onclick="showOss('post', ${p.id})">Ver quem deu Oss</button>` : ''}
    <button class="secondary comment-toggle" data-post="${p.id}" onclick="toggleComments(${p.id}, this)">💬 Comentários (${p.comment_count || 0})</button>
    <div class="comments" data-post="${p.id}" hidden></div>
    ${official ? '<button class="secondary" disabled>Seguindo ✓ · Oficial</button>' : (me && !hideFollow && p.account_id !== me.account.id ? (p.following ? `<button class="secondary" onclick="unfollowAthlete(${p.account_id})">Seguindo ✓</button>` : `<button class="secondary" onclick="followAthlete(${p.account_id}, this)">Seguir</button>`) : '')}
    ${me && (p.account_id === me.account.id || (official && me.account.is_moderator)) ? `<button class="secondary" onclick="deletePost(${p.id})">Excluir</button>` : ''}
  </article>`;
}
window.deletePost = async (id) => {
  if (!confirm('Excluir este post? Ele some do feed e da contagem do desafio.')) return;
  try { await api(`/api/posts/${id}`, { method: 'DELETE' }); loadFeeds(); if (!$('athlete-view').hidden && currentAthleteId) openAthlete(currentAthleteId); } catch (e) { alert(e.message); }
};
// Vídeo do desafio da semana aparecendo na Comunidade: mesmo vídeo, mesmo Oss
// do Desafios — o Oss dado aqui conta para o Troféu da Comunidade.
function entryCard(e) {
  const a = e.athlete;
  return `<article class="card post">
    <div class="post-head" onclick="openAthlete(${e.account_id})">
      ${a.photo_data ? `<img class="avatar" src="${a.photo_data}">` : '<div class="avatar"></div>'}
      <div><b>${esc(a.name)}</b>${verifiedBadge(a)} ${a.nickname ? `“${esc(a.nickname)}”` : ''}<br>
      <span class="muted">${esc(a.category)} · ${esc(a.academy)} · Mestre ${esc(a.professor)}</span>
      ${beltHTML(a.belt, a.belt_degree, true)}</div>
    </div>
    <p class="muted">🎥 Vídeo do desafio: ${esc(e.challenge_title || '')}</p>
    ${e.video_data ? `<video src="${mediaUrl(e.video_data)}" controls></video>` : ''}
    <p class="muted">Postado em ${new Date(e.created_at).toLocaleString('pt-BR')}</p>
    <button data-oss-entry="${e.id}" onclick="ossEntry(${e.id}, this)">${e.oss_by_me ? 'Oss! ✓' : 'Oss'} (${e.oss_count})</button>
    ${e.oss_count ? `<button class="link" data-oss-who="entry-${e.id}" onclick="showOss('entry', ${e.id})">Ver quem deu Oss</button>` : ''}
  </article>`;
}
// Quem deu Oss (abre a janelinha com os nomes).
window.showOss = async (kind, id) => {
  const path = kind === 'entry' ? `/api/challenge-entries/${id}/oss` : `/api/posts/${id}/oss`;
  try {
    const d = await api(path);
    $('oss-list').innerHTML = d.people.map(p => `<div class="follows-row"><div class="post-head" onclick="ossGoProfile(${p.account_id})">${p.photo_data ? `<img class="avatar" src="${p.photo_data}">` : '<div class="avatar"></div>'}<div><b>${esc(p.name)}</b> ${p.nickname ? `“${esc(p.nickname)}”` : ''}</div></div></div>`).join('') || '<p class="muted">Ninguém ainda.</p>';
    $('oss-modal').hidden = false;
  } catch (e) { alert(e.message); }
};
$('btn-close-oss').onclick = () => { $('oss-modal').hidden = true; };
// Tocar no nome/foto de quem deu Oss: fecha a janelinha e abre o perfil da pessoa.
window.ossGoProfile = (id) => { $('oss-modal').hidden = true; openAthlete(id); };
// ---------- Notificações (sininho) ----------
async function loadBellBadge() {
  if (!token) return;
  try {
    const d = await api('/api/notifications');
    const b = $('bell-badge');
    if (d.unread > 0) { b.textContent = d.unread; b.hidden = false; } else b.hidden = true;
  } catch { /* sem sininho se falhar */ }
}
function notifText(n) {
  const nome = n.actor_name ? esc(n.actor_name) : 'Alguém';
  if (n.type === 'oss_post') return `<b>${nome}</b> deu Oss no seu treino 🥋`;
  if (n.type === 'oss_entry') return `<b>${nome}</b> deu Oss no seu vídeo do desafio 🥋`;
  if (n.type === 'comment') return `<b>${nome}</b> comentou: “${esc(n.text || '')}”`;
  if (n.type === 'follow') return `<b>${nome}</b> começou a te seguir`;
  return `<b>${nome}</b> interagiu com você`;
}
window.openNotifications = async () => {
  $('screen-main').hidden = true;
  $('screen-follows').hidden = true;
  $('athlete-view').hidden = true;
  $('screen-notifications').hidden = false;
  window.scrollTo(0, 0);
  const list = $('notifications-list');
  list.innerHTML = '<p class="muted">Carregando…</p>';
  try {
    const d = await api('/api/notifications');
    list.innerHTML = d.notifications.length ? d.notifications.map(n => `
      <div class="notif-row${n.read_at ? '' : ' unread'}" onclick="notifGo('${n.type}', ${n.actor_id || 0})">
        ${n.actor_photo ? `<img class="avatar" src="${n.actor_photo}">` : '<div class="avatar"></div>'}
        <div><div>${notifText(n)}</div><span class="muted">${new Date(n.created_at).toLocaleString('pt-BR')}</span></div>
      </div>`).join('') : '<p class="muted">Nenhuma notificação por aqui. Quando alguém der Oss, comentar ou te seguir, aparece aqui.</p>';
    await api('/api/notifications/read', { method: 'POST' });
    $('bell-badge').hidden = true;
  } catch (e) { list.innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
};
window.closeNotifications = () => { $('screen-notifications').hidden = true; $('screen-main').hidden = false; };
window.notifGo = (type, actorId) => {
  $('screen-notifications').hidden = true;
  if (type === 'follow' && actorId) { openAthlete(actorId); return; }
  if (type === 'oss_entry') { $('screen-main').hidden = false; document.querySelector('nav button[data-tab="community"]').click(); return; }
  if (me?.account?.id) { openAthlete(me.account.id); return; }
  $('screen-main').hidden = false;
};
$('btn-bell').onclick = () => openNotifications();
$('btn-back-notifications').onclick = () => closeNotifications();
// ---------- Zoom de foto (tocar numa foto abre ela grande) ----------
window.zoomPhoto = (src) => { if (!src) return; $('photo-zoom-img').src = src; $('photo-modal').hidden = false; };
$('btn-close-photo').onclick = () => { $('photo-modal').hidden = true; };
$('photo-modal').onclick = (e) => { if (e.target === $('photo-modal')) $('photo-modal').hidden = true; };
// Comentários: só quem segue o atleta pode comentar.
window.toggleComments = async (id, btn) => {
  // A caixa é achada a partir do botão clicado, não pelo id: o mesmo post
  // aparece no For You e na Comunidade, e o id duplicado fazia o navegador
  // abrir a caixa da outra aba (escondida), parecendo que nada acontecia.
  const box = btn.closest('.post').querySelector('.comments');
  if (box.hidden) { box.hidden = false; await loadComments(id, box); }
  else box.hidden = true;
};
async function loadComments(id, box) {
  try {
    const d = await api(`/api/posts/${id}/comments`);
    const html = d.comments.map(c => `<div class="comment">${c.photo_data ? `<img class="avatar" src="${c.photo_data}">` : '<div class="avatar"></div>'}<div><b>${esc(c.name)}</b> ${c.nickname ? `“${esc(c.nickname)}”` : ''} <span class="muted">${new Date(c.created_at).toLocaleString('pt-BR')}</span><p>${esc(c.text)}</p></div>${c.can_delete ? `<button onclick="deleteComment(${c.id}, ${id}, this)">Excluir</button>` : ''}</div>`).join('')
      + (d.can_comment
        ? `<div class="row"><input placeholder="Escreva um comentário..." maxlength="500"><button onclick="sendComment(${id}, this)">Comentar</button></div>`
        : `<p class="muted">Só quem segue o atleta pode comentar.</p>`);
    box.innerHTML = html;
    // Se a caixa desse mesmo post já estava aberta em outro lugar (For You,
    // Comunidade ou perfil), atualiza ela também — senão o comentário novo
    // só aparece onde a pessoa escreveu.
    document.querySelectorAll(`.comments[data-post="${id}"]:not([hidden])`).forEach(b => { if (b !== box) b.innerHTML = html; });
    // Atualiza o número em TODOS os lugares onde esse post aparece (For You,
    // Comunidade e perfil do atleta): o mesmo post tem um botão em cada aba.
    document.querySelectorAll(`button.comment-toggle[data-post="${id}"]`).forEach(b => b.textContent = `💬 Comentários (${d.comments.length})`);
  } catch (e) { box.innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
}
window.sendComment = async (id, btn) => {
  const box = btn.closest('.comments');
  const input = box.querySelector('input');
  const text = input.value.trim();
  if (!text) return;
  try { await api(`/api/posts/${id}/comments`, { method: 'POST', body: JSON.stringify({ text }) }); loadComments(id, box); }
  catch (e) { alert(e.message); }
};
window.deleteComment = async (cid, pid, btn) => {
  if (!confirm('Excluir este comentário?')) return;
  try { await api(`/api/comments/${cid}`, { method: 'DELETE' }); loadComments(pid, btn.closest('.comments')); } catch (e) { alert(e.message); }
};
window.modAcademy = async (id, action) => { try { await api(`/api/moderation/academy-requests/${id}/${action}`, { method: 'POST' }); loadFeeds(); } catch (e) { alert(e.message); } };
// Oss: o dado é um só no servidor, mas o mesmo post aparece em vários
// lugares da tela (Tatame, Comunidade e perfil) e cada lugar tem o seu
// botão. Ao dar ou tirar o Oss, atualiza TODOS os botões daquele post —
// antes só o botão clicado mudava, e nos outros lugares parecia que o
// Oss não tinha ido (mesmo problema que os comentários tiveram).
function syncOssButtons(kind, id, d) {
    const attr = kind === 'entry' ? 'data-oss-entry' : 'data-oss-post';
  const label = `${d.oss_by_me ? 'Oss! ✓' : 'Oss'} (${d.oss_count})`;
  document.querySelectorAll(`[${attr}="${id}"]`).forEach(b => {
      b.textContent = label;
    const card = b.closest('.post');
    if (!card) return;
    let who = card.querySelector(`[data-oss-who="${kind}-${id}"]`);
    if (d.oss_count > 0 && !who) {
        who = document.createElement('button');
      who.className = 'link';
      who.setAttribute('data-oss-who', `${kind}-${id}`);
      who.setAttribute('onclick', `showOss('${kind}', ${id})`);
      who.textContent = 'Ver quem deu Oss';
      b.after(who);
    }
    if (d.oss_count === 0 && who) who.remove();
  });
}
window.ossPost = async (id, btn) => { try { const d = await api(`/api/posts/${id}/oss`, { method: 'POST' }); syncOssButtons('post', id, d); } catch (e) { alert(e.message); } };
window.followAthlete = async (id, btn) => { try { await api(`/api/follow/${id}`, { method: 'POST' }); if (btn) btn.textContent = 'Seguindo ✓'; afterFollowChange(); } catch (e) { alert(e.message); } };
window.unfollowAthlete = async (id) => { try { await api(`/api/follow/${id}`, { method: 'DELETE' }); afterFollowChange(); } catch (e) { alert(e.message); } };
async function afterFollowChange() {
  if (currentFollows) showFollowsList(currentFollows.id, currentFollows.kind, currentFollows.returnTo);
  loadFeeds();
  if (me?.account?.id) refreshCounts(me.account.id);
  if (currentAthleteId && currentAthleteId !== me?.account?.id) refreshCounts(currentAthleteId);
}
// Atualiza só os números do perfil (sem recarregar a tela toda)
async function refreshCounts(id) {
  try {
    const d = await api(`/api/athletes/${id}`);
    const set = (k, v) => { const el = document.getElementById(`fc-${k}-${id}`); if (el) el.textContent = v; };
    set('posts', d.stats.trainings); set('followers', d.followers_count); set('following', d.following_count);
  } catch { /* números ficam como estavam */ }
}
window.reportPost = async (id) => {
  const reason = prompt('Motivo da denúncia:\n1 conteúdo impróprio/nudez\n2 besteira/fora do tema\n3 propaganda/divulgação\n4 spam\n5 outro\nDigite o número:');
  const map = { '1': 'conteúdo impróprio/nudez', '2': 'besteira/fora do tema', '3': 'propaganda/divulgação', '4': 'spam', '5': 'outro' };
  if (!map[reason]) return;
  const details = prompt('Detalhes (opcional):') || '';
  try { const d = await api(`/api/posts/${id}/report`, { method: 'POST', body: JSON.stringify({ reason: map[reason], details }) }); alert(d.message); } catch (e) { alert(e.message); }
};
window.openAthlete = async (id) => {
  try {
    const d = await api(`/api/athletes/${id}`);
    currentAthleteId = id;
    // Tela só do perfil: esconde o app principal inteiro (o feed fica por
    // trás, mas não aparece ao rolar — antes o perfil ficava embaixo do
    // For You na mesma página, e subir a rolagem voltava pro feed).
    $('screen-main').hidden = true;
    $('screen-follows').hidden = true;
    $('athlete-view').hidden = false;
    $('athlete-detail').hidden = false; $('athlete-posts').hidden = false;
    window.scrollTo(0, 0);
    $('athlete-detail').innerHTML = `
      <div class="profile-top">
        ${d.athlete.photo_data ? `<img class="avatar-lg" src="${d.athlete.photo_data}" onclick="zoomPhoto(this.src)">` : '<div class="avatar-lg" style="background:#333"></div>'}
        ${followCountsHTML(d.athlete.account_id, d.stats.trainings, d.followers_count, d.following_count, id, d.athlete.official ? 'posts' : 'treinos')}
      </div>
      <h2>${esc(d.athlete.name)}${verifiedBadge(d.athlete)}${officialBadge(d.athlete)} ${!d.athlete.official && d.athlete.nickname ? `“${esc(d.athlete.nickname)}”` : ''}</h2>
      ${d.athlete.official ? '<p>Perfil oficial · A comunidade do Jiu-Jitsu</p>' : `<p>${esc(d.athlete.category)}</p>
      ${beltHTML(d.athlete.belt, d.athlete.belt_degree)}`}
      ${d.athlete.bio ? `<p class="bio">“${esc(d.athlete.bio)}”</p>` : ''}
      ${!d.athlete.official && locationHTML(d.athlete) ? `<p class="muted">📍 ${locationHTML(d.athlete)}</p>` : ''}
      ${d.athlete.official ? '' : `<p>${esc(d.athlete.academy)} · Mestre/professor: ${esc(d.athlete.professor)}</p>`}
      ${d.athlete.official
        ? `<div class="stats"><div><b>${d.stats.trainings}</b>Publicações</div></div><button class="secondary" disabled>Seguindo ✓ · Oficial</button><button class="btn-whatsapp-invite" onclick="inviteTrainingPartnerWhatsApp()">Chamar minha equipe no WhatsApp</button>`
        : `<div class="stats"><div><b>${d.stats.trainings}</b>Treinos</div><div><b>${Math.floor(d.stats.mat_minutes / 60)}h${d.stats.mat_minutes % 60 ? ' ' + (d.stats.mat_minutes % 60) + 'min' : ''}</b>Tempo de tatame</div><div><b>${d.stats.rolls_month}</b>Rolas no mês</div><div><b>${d.stats.seals}</b>Selos de desafio</div><div><b>${d.stats.trophies || 0}</b>Troféus</div><div><b>${d.stats.streak_weeks || 0}</b>semanas seguidas treinando</div></div>
      ${!d.is_me ? `<button onclick="followAthlete(${d.athlete.account_id}, this)">${d.following ? 'Seguindo ✓' : 'Seguir'}</button>` : '<button onclick="showProfileForm()">✏️ Editar perfil</button>'}
      ${me?.account?.is_moderator && !d.is_me ? `<button class="secondary" onclick="toggleVerify(${d.athlete.account_id}, ${!!d.athlete.verified})">${d.athlete.verified ? 'Remover verificação' : 'Marcar como verificado'}</button>` : ''}`}`;
    $('athlete-posts').innerHTML = uniqPosts(d.posts).map(p => postCard(p, true)).join('') || '<p class="muted">Ainda sem posts.</p>';
  } catch (e) { alert(e.message); }
};
// Selo de professor verificado: só o moderador marca ou remove, e nunca no próprio perfil.
window.toggleVerify = async (id, currentlyVerified) => {
  try { await api(`/api/moderation/athletes/${id}/verify`, { method: 'POST', body: JSON.stringify({ verified: !currentlyVerified }) }); openAthlete(id); } catch (e) { alert(e.message); }
};
$('btn-back-feed').onclick = () => { $('athlete-view').hidden = true; $('screen-main').hidden = false; window.scrollTo(0, 0); };
$('btn-back-follows').onclick = closeFollowsList;

// Um post nunca pode aparecer duas vezes no mesmo feed, mesmo que a resposta
// venha repetida: filtra por id antes de desenhar.
function uniqPosts(list) { const seen = new Set(); return (list || []).filter(p => { if (seen.has(p.id)) return false; seen.add(p.id); return true; }); }
// ---------- Novidades: meta semanal, resumo, ranking, eventos, grupos, ranking global, mapa ----------
// Cada busca nova tem seu próprio try/catch: se o backend novo falhar, o feed continua.
function fmtHours(v) { return Number(v || 0).toLocaleString('pt-BR') + 'h'; }

async function loadWeeklyGoal() {
  const box = $('weekly-goal'); if (!box) return;
  try {
    const d = await api('/api/weekly-goal');
    if (!d.goal) {
      box.innerHTML = `<div class="card"><h3>Meta da semana</h3><p class="muted">Escolha uma meta para esta semana e acompanhe o progresso aqui.</p>
        <div class="row"><label>Tipo <select id="wg-type"><option value="hours">Horas de treino</option><option value="rolls">Rolas</option><option value="days">Dias de treino</option></select></label>
        <label>Meta <input id="wg-target" type="number" min="1" value="5"></label></div>
        <button onclick="setWeeklyGoal()">Definir minha meta da semana</button></div>`;
      return;
    }
    const g = d.goal, p = d.progress || {};
    const current = p.current ?? 0, target = p.target ?? g.target;
    const pct = Math.min(100, Math.round((p.progress ?? (target ? current / target : 0)) * 100));
    const label = g.type === 'hours' ? 'horas de treino' : g.type === 'rolls' ? 'rolas' : 'dias de treino';
    const text = g.type === 'hours' ? `${fmtHours(current)} de ${fmtHours(target)}` : g.type === 'rolls' ? `${current} de ${target} rolas` : `${current} de ${target} dias`;
    box.innerHTML = `<div class="card"><h3>Meta da semana: ${target} ${label}</h3><p>${text}</p><div class="progress"><div style="width:${pct}%"></div></div></div>`;
  } catch { box.innerHTML = ''; }
}
window.setWeeklyGoal = async () => {
  const target = parseInt($('wg-target').value, 10);
  if (!target || target < 1) return alert('Informe uma meta maior que zero.');
  try { await api('/api/weekly-goal', { method: 'POST', body: JSON.stringify({ type: $('wg-type').value, target }) }); loadWeeklyGoal(); } catch (e) { alert(e.message); }
};

// O card "Sua semana passada" (resumo semanal) foi removido a pedido do
// Pedro em 2026-12-06: por enquanto essa informação não é necessária. A rota
// /api/weekly-summary continua no servidor para quando ele quiser de volta.

function rankingRows(list, valueFn) {
  return (list || []).slice(0, 10).map((a, i) => `<div class="follows-row"><div class="post-head">${a.photo_data ? `<img class="avatar" src="${a.photo_data}">` : '<div class="avatar"></div>'}<div><b>${i + 1}° ${esc(a.name)}</b>${verifiedBadge(a)} ${a.nickname ? `“${esc(a.nickname)}”` : ''}<br><span class="muted">${valueFn(a)}</span></div></div></div>`).join('');
}
async function loadWeeklyRanking() {
  const box = $('weekly-ranking'); if (!box) return;
  try {
    const d = await api('/api/community/weekly-ranking');
    const mine = (d.my_position_hours == null && d.my_position_rolls == null)
      ? 'Você ainda não treinou esta semana'
      : `Você está em ${d.my_position_hours ?? '—'}° por horas e ${d.my_position_rolls ?? '—'}° por rolas`;
    // Fechado por padrão: a lista completa é comprida e empurra o feed para
    // baixo. Só abre quando a pessoa toca em "Ver ranking".
    box.innerHTML = `<div class="card"><h3>🏆 Ranking da semana</h3>
      <p class="muted">${mine}</p>
      <button class="secondary" onclick="toggleWeeklyRanking(this)">Ver ranking</button>
      <div class="weekly-ranking-list" hidden>
      <h3>Top 10 da semana — por horas</h3>${rankingRows(d.by_hours, a => fmtHours(a.hours)) || '<p class="muted">Ninguém treinou ainda esta semana.</p>'}
      <h3>Top 10 da semana — por rolas</h3>${rankingRows(d.by_rolls, a => `${a.rolls || 0} rolas`) || '<p class="muted">Ninguém treinou ainda esta semana.</p>'}
      </div></div>`;
  } catch { box.innerHTML = ''; }
}
window.toggleWeeklyRanking = (btn) => {
  const list = btn.closest('.card').querySelector('.weekly-ranking-list');
  if (!list) return;
  list.hidden = !list.hidden;
  btn.textContent = list.hidden ? 'Ver ranking' : 'Esconder ranking';
};

async function loadCommunityEvents() {
  const box = $('community-events'); if (!box) return;
  try {
    const d = await api('/api/community/events');
    const form = me?.account?.is_moderator ? `<div class="card"><h3>Criar evento</h3>
      <input id="ev-title" placeholder="Título (ex.: Aulão de sábado)">
      <label>Tipo <select id="ev-type"><option>aulão</option><option>seminário</option><option>graduação</option><option>open mat</option><option>competição interna</option></select></label>
      <label>Data e hora <input id="ev-date" type="datetime-local"></label>
      <input id="ev-location" placeholder="Local">
      <input id="ev-desc" placeholder="Descrição">
      <label>Vagas (opcional) <input id="ev-spots" type="number" min="1"></label>
      <button onclick="submitNewEvent()">Criar evento</button></div>` : '';
    const list = (d.events || []).length ? (d.events || []).map(ev => `<div class="card"><h3>${esc(ev.title)}</h3>
      <p class="muted">${esc(ev.type || '')}${ev.event_date ? ' · ' + new Date(ev.event_date).toLocaleString('pt-BR') : ''}${ev.location ? ' · ' + esc(ev.location) : ''}</p>
      ${ev.description ? `<p>${esc(ev.description)}</p>` : ''}
      <p><span class="badge">${ev.rsvp_count || 0} confirmados</span> <span class="badge">${ev.spots_left === 0 ? 'Vagas esgotadas' : (ev.max_spots ? `${ev.spots_left} vagas restantes` : 'Vagas abertas')}</span></p>
      <button onclick="rsvpEvent(${ev.id})" ${ev.spots_left === 0 && !ev.rsvp_by_me ? 'disabled' : ''}>${ev.rsvp_by_me ? 'Não vou' : 'Vou'}</button> ${(ev.created_by === me?.account?.id || me?.account?.is_moderator) ? `<button class="link" onclick="deleteEvent(${ev.id})">Excluir evento</button>` : ''}</div>`).join('')
      : `<p class="muted">Nenhum evento marcado. Quando o professor marcar um aulão ou seminário, aparece aqui.</p>`;
    box.innerHTML = form + list;
  } catch { box.innerHTML = ''; }
}
// ATENÇÃO ao nome: esta função NÃO pode se chamar "createEvent" — o
// navegador tem um createEvent próprio (document.createEvent) e o clique
// no botão chamava ele em vez desta função: o botão "Criar evento" não
// fazia nada, sem nenhum aviso (bug achado em 2026-12-06, depois de duas
// tentativas do Pedro). Por isso ela se chama submitNewEvent.
window.submitNewEvent = async () => {
  try {
    const title = $('ev-title').value.trim();
    // A data do campo está no fuso do celular de quem cria o evento; converter
    // para ISO (UTC) antes de enviar. Sem isso, o servidor gravava o horário
    // como se já fosse UTC e o evento aparecia 3 horas mais cedo pra todo
    // mundo (bug achado em 2026-12-06: treinão das 07:00 aparecia às 04:00).
    const event_date = $('ev-date').value ? new Date($('ev-date').value).toISOString() : '';
    if (!title || !event_date) return alert('Informe o título e a data do evento.');
    const spots = parseInt($('ev-spots').value, 10);
    await api('/api/community/events', { method: 'POST', body: JSON.stringify({ title, type: $('ev-type').value, event_date, location: $('ev-location').value.trim(), description: $('ev-desc').value.trim(), max_spots: spots || null }) });
    loadCommunityEvents();
  } catch (e) { alert(e.message); }
};
window.rsvpEvent = async (id) => {
  try { await api(`/api/community/events/${id}/rsvp`, { method: 'POST' }); loadCommunityEvents(); } catch (e) { alert(e.message); }
};
window.deleteEvent = async (id) => {
  if (!confirm('Excluir este evento? Quem confirmou presença vai deixar de vê-lo.')) return;
  try { await api(`/api/community/events/${id}`, { method: 'DELETE' }); loadCommunityEvents(); } catch (e) { alert(e.message); }
};

async function loadGroupChallenges() {
  const box = $('group-challenges'); if (!box) return;
  try {
    const d = await api('/api/group-challenges');
    // O formulário só é desenhado uma vez: redesenhar a cada loadFeeds apagaria o que a pessoa está digitando.
    if (!$('gc-title')) {
      box.innerHTML = `<div class="card"><h3>Criar desafio em grupo</h3>
        <input id="gc-title" placeholder="Título do desafio">
        <div class="row"><label>Tipo <select id="gc-type"><option value="hours">Horas</option><option value="rolls">Rolas</option></select></label>
        <label>Meta <input id="gc-target" type="number" min="1" value="10"></label></div>
        <button onclick="createGroupChallenge()">Criar desafio em grupo</button></div><div id="gc-list"></div>`;
    }
    const list = $('gc-list');
    list.innerHTML = (d.challenges || []).map(c => {
      const pct = Math.min(100, Math.round((c.progress ?? (c.target_value ? (c.total || 0) / c.target_value : 0)) * 100));
      const unit = c.target_type === 'hours' ? 'h' : 'rolas';
      return `<div class="card"><h3>${esc(c.title)}</h3>
        <p class="muted">${(c.members || []).map(m => esc(m.nickname || m.name)).join(', ') || 'Ninguém entrou ainda'} · ${c.members_count ?? (c.members || []).length} ${(c.members_count ?? (c.members || []).length) === 1 ? 'membro' : 'membros'}</p>
        <p>${c.total || 0} de ${c.target_value} ${unit}</p><div class="progress"><div style="width:${pct}%"></div></div>
        ${c.joined_by_me ? `<button class="secondary" onclick="leaveGroupChallenge(${c.id})">Sair do desafio</button>` : `<button onclick="joinGroupChallenge(${c.id})">Entrar</button>`}</div>`;
    }).join('') || '<p class="muted">Nenhum desafio em grupo ainda. Crie o primeiro!</p>';
  } catch { /* deixa o container como está; tenta de novo no próximo loadFeeds */ }
}
window.createGroupChallenge = async () => {
  const title = $('gc-title').value.trim();
  const target_value = parseInt($('gc-target').value, 10);
  if (!title) return alert('Dê um título ao desafio.');
  if (!target_value || target_value < 1) return alert('Informe uma meta maior que zero.');
  try { await api('/api/group-challenges', { method: 'POST', body: JSON.stringify({ title, target_type: $('gc-type').value, target_value }) }); loadGroupChallenges(); } catch (e) { alert(e.message); }
};
window.joinGroupChallenge = async (id) => { try { await api(`/api/group-challenges/${id}/join`, { method: 'POST' }); loadGroupChallenges(); } catch (e) { alert(e.message); } };
window.leaveGroupChallenge = async (id) => { try { await api(`/api/group-challenges/${id}/leave`, { method: 'POST' }); loadGroupChallenges(); } catch (e) { alert(e.message); } };

function renderGlobalRankingShell() {
  const box = $('global-ranking'); if (!box || $('gr-belt')) return;
  box.innerHTML = `<div class="card"><h3>Ranking global do mês</h3>
    <div class="row"><label>Faixa <select id="gr-belt"><option value="">Todas</option><option>Branca</option><option>Azul</option><option>Roxa</option><option>Marrom</option><option>Preta</option></select></label>
    <label>Categoria <select id="gr-category"><option value="">Todas</option><option>Juvenil</option><option>Adulto</option><option>Master 1</option><option>Master 2</option><option>Master 3</option><option>Master 4</option><option>Master 5</option><option>Master 6</option></select></label></div>
    <button onclick="loadGlobalRanking()">Ver ranking</button><div id="gr-list"></div></div>`;
}
window.loadGlobalRanking = async () => {
  const list = $('gr-list'); if (!list) return;
  try {
    const q = new URLSearchParams();
    if ($('gr-belt').value) q.set('belt', $('gr-belt').value);
    if ($('gr-category').value) q.set('category', $('gr-category').value);
    const d = await api('/api/rankings/global' + (q.toString() ? '?' + q.toString() : ''));
    list.innerHTML = (d.ranking || []).slice(0, 10).map((a, i) => `<div class="follows-row"><div class="post-head">${a.photo_data ? `<img class="avatar" src="${a.photo_data}">` : '<div class="avatar"></div>'}<div><b>${i + 1}° ${esc(a.name)}</b>${verifiedBadge(a)} ${a.nickname ? `“${esc(a.nickname)}”` : ''}<br><span class="muted">Faixa ${esc(a.belt)}${a.belt_degree ? ' · ' + a.belt_degree + 'º grau' : ''} · ${esc(a.category)} · ${esc(a.academy)}</span><br><span class="badge">${a.rolls || 0} rolas no mês</span></div></div></div>`).join('') || '<p class="muted">Ninguém nesse filtro ainda.</p>';
  } catch (e) { list.innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
};

async function loadFeeds() {
  try {
    const fy = await api('/api/feed/for-you'); $('feed-foryou').innerHTML = uniqPosts(fy.posts).map(postCard).join('') || '<p class="muted">Ninguém que você segue postou ainda. Abra um perfil e clique em Seguir.</p>';
    // A Comunidade tem o vídeo do desafio, que é pesado — se ela falhar agora,
    // o resto (desafio mensal etc.) continua carregando em vez de sumir junto.
    try {
      const cm = await api('/api/feed/community');
      $('community-title').textContent = 'Comunidade — ' + (cm.academy || '');
      $('community-count').textContent = cm.member_count ? `${cm.member_count} ${cm.member_count === 1 ? 'pessoa' : 'pessoas'} nessa comunidade` : '';
      // Tudo em ordem de postagem (mais recente primeiro): o vídeo do desafio
      // não fica mais preso no topo — ele aparece na hora em que foi postado.
      const timeline = [
        ...uniqPosts(cm.entries || []).map(e => ({ at: e.created_at, html: entryCard(e) })),
        ...uniqPosts(cm.posts).map(p => ({ at: p.created_at, html: postCard(p) }))
      ].sort((a, b) => new Date(b.at) - new Date(a.at));
      $('feed-community').innerHTML = timeline.map(t => t.html).join('') || '<p class="muted">Ainda sem posts da sua academia.</p>';
      await loadWeeklyRanking();
      await loadCommunityEvents();
    } catch { /* tenta de novo ao abrir o app */ }
    try {
      const m = await api('/api/challenge/monthly');
      $('monthly').innerHTML = `<p>${m.rolls} de ${m.target_rolls} rolas de ${m.minutes_per_roll} min neste mês (${m.minutes} min de rola)</p><div class="progress"><div style="width:${Math.round(m.progress * 100)}%"></div></div><p class="muted">${m.progress >= 1 ? '🏆 Concluído! Você ganhou o troféu.' : 'O desafio zera todo mês. Não conta rolas da vida toda.'}</p>`;
    } catch { /* o desafio mensal volta ao abrir o app de novo */ }
    // Desafio mensal de horas (só depende de você completar) + avisos de troféu.
    try {
      const h = await api('/api/challenge/monthly-hours');
      const fmt = mins => `${Math.floor(mins / 60)}h${mins % 60 ? ' ' + (mins % 60) + 'min' : ''}`;
      $('monthly-hours').innerHTML = h.challenge
        ? `<h3>${esc(h.challenge.title)}</h3><p>${fmt(h.minutes)} de ${fmt(h.challenge.target_minutes)} de treino em ${esc(h.challenge.month_name)}</p><div class="progress"><div style="width:${Math.round(h.progress * 100)}%"></div></div><p class="muted">${h.completed ? '🏆 Concluído! Você ganhou o troféu.' : esc(h.challenge.description || '')}</p>`
        : '';
    } catch { $('monthly-hours').innerHTML = ''; }
    try {
      const t = await api('/api/trophies/pending');
      $('trophy-alerts').innerHTML = t.trophies.map(tr => tr.kind === 'weekly'
        ? `<div class="card trophy-alert"><h3>🏆 Você ganhou o Troféu da Comunidade!</h3><p>Atleta, você ganhou o Troféu da Semana pela sua comunidade (${esc(tr.academy || '')}) com o vídeo da ${esc(tr.challenge_title || 'Semana da Raspagem')}! Quer postar no seu feed?</p><button onclick="postTrophy(${tr.id})">Sim, postar no meu feed</button><button class="secondary" onclick="dismissTrophy(${tr.id})">Não, obrigado</button></div>`
        : `<div class="card trophy-alert"><h3>🏆 Desafio de ${esc(tr.month_name || '')} concluído com sucesso!</h3><p>Você completou ${esc(tr.monthly_title || 'o desafio mensal')}. Deseja postar no seu feed?</p><button onclick="postTrophy(${tr.id})">Sim, postar no meu feed</button><button class="secondary" onclick="dismissTrophy(${tr.id})">Não, obrigado</button></div>`).join('');
    } catch { $('trophy-alerts').innerHTML = ''; }
    const ch = await api('/api/challenges');
    $('challenges-list').innerHTML = ch.challenges.map((c, i) => `
      <div class="card"><h3>${i === 0 ? '🏆 ' : ''}${esc(c.title)}</h3><p>${esc(c.description || '')}</p>
      <p class="muted">🏆 No domingo à noite, o vídeo com mais Oss de cada academia ganha o Troféu da Comunidade! O ganhador recebe um aviso e pode postar o troféu no feed.</p>
      <label>Vídeo da raspagem (até 30s) <input type="file" accept="video/*" id="ch-video-${c.id}"></label>
      <button onclick="sendChallenge(${c.id})">Enviar vídeo do desafio</button>
      <p class="muted">Seu vídeo vai direto para a Comunidade da sua academia — é lá que o pessoal vê e dá Oss.</p>
      </div>`).join('');
    await loadWeeklyGoal();
    await loadGroupChallenges();
    renderGlobalRankingShell();
    if (me?.account.is_moderator) {
      // Mostra só o BOTÃO da Moderação no menu. A seção em si só aparece quando
      // a pessoa toca no botão (o menu controla isso). Antes o loadFeeds mostrava
      // a seção também, e o conteúdo da Moderação aparecia no meio da página,
      // misturado com o For You e com o perfil do atleta.
      $('nav-moderation').hidden = false;
      try {
        const s = await api('/api/moderation/stats');
        $('mod-stats').innerHTML = `<div class="card"><h3>Números do BJJComm</h3><div class="stats"><div><b>${s.accounts}</b>Cadastros</div><div><b>${s.confirmed}</b>E-mails confirmados</div><div><b>${s.profiles}</b>Perfis completos</div><div><b>${s.trainings}</b>Treinos postados</div><div><b>${s.rolls_month}</b>Rolas no mês</div><div><b>${s.videos}</b>Vídeos de desafio</div><div><b>${s.reports}</b>Denúncias</div></div></div>`;
      } catch (e) { /* sem números por enquanto */ }
      // Academias novas pedidas pelos atletas: o moderador aprova ou rejeita aqui.
      try {
        const ar = await api('/api/moderation/academy-requests');
        $('mod-academies').innerHTML = ar.requests.length
          ? `<div class="card"><h3>Academias novas para aprovar</h3>${ar.requests.map(x => `<div class="follows-row"><div class="post-head"><div><b>${esc(x.name)}</b><br><span class="muted">${esc(x.location || 'sem localização')} · pedido por ${esc(x.requester_name || '?')}</span></div></div><button onclick="modAcademy(${x.id}, 'approve')">Aprovar</button><button class="secondary" onclick="modAcademy(${x.id}, 'reject')">Rejeitar</button></div>`).join('')}</div>`
          : '';
      } catch { $('mod-academies').innerHTML = ''; }
      const q = await api('/api/moderation/queue');
      $('mod-queue').innerHTML = q.queue.map(item => `
        <div class="card"><p><b>${esc(item.name)}</b> — ${item.report_count} denúncia(s)</p>
        ${item.photo_data ? `<img class="post-photo" src="${item.photo_data}" onclick="zoomPhoto(this.src)">` : ''}
        <p class="muted">${(item.reports || []).map(r => `${esc(r.reason)} (por ${esc(r.reporter || '?')})`).join(' · ')}</p>
        <button onclick="modAction(${item.id}, 'hide')">Ocultar</button>
        <button class="secondary" onclick="modAction(${item.id}, 'unhide')">Mostrar de novo</button>
        <button onclick="modAction(${item.id}, 'remove')">Remover de vez</button></div>`).join('') || '<p class="muted">Nenhuma denúncia na fila.</p>';
    }
  } catch (e) { console.error(e); }
}
window.sendChallenge = async (cid) => {
  const f = $('ch-video-' + cid)?.files?.[0]; if (!f) return alert('Escolha um vídeo.');
  // Vídeo do desafio da semana: também no máximo 30 segundos (regra do Pedro, 2026-12-06).
  try {
    const dur = await videoDuration(f);
    if (dur > 31) return alert('O vídeo do desafio pode ter no máximo 30 segundos. Escolha um vídeo mais curto.');
    if (f.size > 18 * 1024 * 1024) return alert('Esse vídeo está muito pesado. Tente um vídeo mais curto ou em qualidade menor.');
  } catch (e) { return alert(e.message); }
  const data = await fileToDataUrl(f);
  try { await api(`/api/challenges/${cid}/entries`, { method: 'POST', body: JSON.stringify({ video_data: data, title: f.name }) }); alert('Vídeo enviado! Ele já está na Comunidade da sua academia.'); loadFeeds(); } catch (e) { alert(e.message); }
};
window.ossEntry = async (id, btn) => { try { const d = await api(`/api/challenge-entries/${id}/oss`, { method: 'POST' }); syncOssButtons('entry', id, d); } catch (e) { alert(e.message); } };
window.modAction = async (id, action) => { try { await api(`/api/moderation/posts/${id}/${action}`, { method: 'POST' }); loadFeeds(); } catch (e) { alert(e.message); } };
window.postTrophy = async (id) => { try { await api(`/api/trophies/${id}/post`, { method: 'POST' }); alert('Troféu postado no seu feed! 🏆'); loadFeeds(); } catch (e) { alert(e.message); } };
window.dismissTrophy = async (id) => { try { await api(`/api/trophies/${id}/dismiss`, { method: 'POST' }); loadFeeds(); } catch (e) { alert(e.message); } };

async function searchAthletes() {
  const q = $('search-q').value.trim();
  if (q.length < 2) { $('search-results').innerHTML = '<p class="muted">Digite pelo menos 2 letras do nome ou do apelido.</p>'; return; }
  try {
    const d = await api('/api/athletes/search?q=' + encodeURIComponent(q));
    $('search-results').innerHTML = d.athletes.map(a => `
      <div class="card post">
        <div class="post-head" onclick="openAthlete(${a.account_id})">
          ${a.photo_data ? `<img class="avatar" src="${a.photo_data}">` : '<div class="avatar"></div>'}
          <div><b>${esc(a.name)}</b>${verifiedBadge(a)}${officialBadge(a)} ${!a.official && a.nickname ? `“${esc(a.nickname)}”` : ''}<br>
          ${a.official ? '<span class="muted">Perfil oficial · A comunidade do Jiu-Jitsu</span>' : `<span class="muted">${esc(a.category)} · ${esc(a.academy)} · Mestre ${esc(a.professor)}</span>
          ${locationHTML(a) ? `<br><span class="muted">📍 ${locationHTML(a)}</span>` : ''}
          ${beltHTML(a.belt, a.belt_degree, true)}`}</div>
        </div>
        ${a.official ? '<button class="secondary" disabled>Seguindo ✓ · Oficial</button>' : (!a.is_me ? `<button onclick="followAthlete(${a.account_id}, this)">${a.following ? 'Seguindo ✓' : 'Seguir'}</button>` : '')}
      </div>`).join('') || '<p class="muted">Ninguém com esse nome. Confira a escrita ou peça pra ele criar a conta no BJJComm.</p>';
  } catch (e) { $('search-results').innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
}
$('btn-search').onclick = searchAthletes;
$('search-q').oninput = () => { clearTimeout(window._searchT); window._searchT = setTimeout(searchAthletes, 500); };

// Seguindo e Seguidores estilo Instagram: números pequenos do lado da foto;
// tocar no número abre a lista NUMA TELA SÓ DELA (não embaixo do feed).
let currentFollows = null;
let currentAthleteId = null;
function followCountsHTML(id, posts, followers, following, returnTo, postsLabel = 'treinos') {
  return `<div class="follow-counts">
    <div class="fc"><b id="fc-posts-${id}">${posts}</b><span>${postsLabel}</span></div>
    <button class="fc" onclick="showFollowsList(${id},'followers','${returnTo}')"><b id="fc-followers-${id}">${followers}</b><span>seguidores</span></button>
    <button class="fc" onclick="showFollowsList(${id},'following','${returnTo}')"><b id="fc-following-${id}">${following}</b><span>seguindo</span></button>
  </div>`;
}
async function showFollowsList(id, kind, returnTo) {
  const panel = $('follows-list');
  if (!panel) return;
  const title = kind === 'followers' ? 'Seguidores' : 'Seguindo';
  currentFollows = { id, kind, returnTo };
  // Tela só da lista: esconde o app principal inteiro (feed, abas, perfil)
  // e o perfil do atleta, se estava aberto.
  $('screen-main').hidden = true;
  $('athlete-view').hidden = true;
  $('screen-follows').hidden = false;
  panel.innerHTML = `<h3>${title}</h3><p class="muted">Carregando…</p>`;
  window.scrollTo(0, 0);
  try {
    const d = await api(`/api/athletes/${id}/${kind}`);
    const row = a => `
      <div class="follows-row">
        <div class="post-head" onclick="openAthlete(${a.account_id})">
          ${a.photo_data ? `<img class="avatar" src="${a.photo_data}">` : '<div class="avatar"></div>'}
          <div><b>${esc(a.name)}</b>${officialBadge(a)} ${!a.official && a.nickname ? `“${esc(a.nickname)}”` : ''}<br>
          <span class="muted">${a.official ? 'Perfil oficial · A comunidade do Jiu-Jitsu' : `${esc(a.category)} · ${esc(a.academy)}`}</span></div>
        </div>
        ${a.official ? '<button class="secondary" disabled>Seguindo ✓ · Oficial</button>' : (a.is_me ? '' : a.following ? `<button class="secondary" onclick="unfollowAthlete(${a.account_id})">Deixar de seguir</button>` : `<button onclick="followAthlete(${a.account_id}, this)">Seguir de volta</button>`)}
      </div>`;
    panel.innerHTML = `<h3>${title} (${d.athletes.length})</h3>` +
      (d.athletes.map(row).join('') || `<p class="muted">${kind === 'followers' ? 'Ninguém segue ainda.' : 'Ainda não segue ninguém. Busque um amigo na aba Buscar.'}</p>`);
  } catch (e) { panel.innerHTML = `<h3>${title}</h3><p class="muted">${esc(e.message)}</p>`; }
}
// Só esconde a tela da lista, sem navegar (usado ao trocar de aba).
function hideFollowsScreen() {
  $('screen-follows').hidden = true;
  $('screen-main').hidden = false;
  currentFollows = null;
}
async function loadMyTimeline() {
  const el = $('my-timeline');
  if (!el || !me?.profile) return;
  try {
    const d = await api('/api/me/timeline');
    el.innerHTML = '<h3 style="margin:18px 4px 8px">📜 Minhas postagens e conquistas</h3>' + (d.items.length
      ? d.items.map(it => it.type === 'post' ? postCard(it.post) : trophyTimelineCard(it.trophy, it.at)).join('')
      : '<p class="muted">Você ainda não postou nenhum treino. Quando postar, aparece aqui.</p>');
  } catch { el.innerHTML = ''; }
}
function trophyTimelineCard(t, at) {
  const date = new Date(at).toLocaleDateString('pt-BR');
  let title = '🏆 Troféu conquistado';
  if (t.kind === 'weekly') title = `🏆 Troféu da Comunidade — ${esc(t.challenge_title || 'Desafio da semana')}${t.academy ? ` (${esc(t.academy)})` : ''}`;
  else if (t.kind === 'rolls') title = `🏆 Desafio de ${esc(t.month_name || '')} concluído — 36 rolas no mês`;
  else if (t.kind === 'monthly') title = `🏆 Desafio de ${esc(t.month_name || '')} concluído — ${esc(t.monthly_title || 'Desafio mensal')}`;
  return `<div class="card trophy-alert"><h3>${title}</h3><p class="muted">${date}</p></div>`;
}
function showProfileTab() {
  document.querySelectorAll('nav button').forEach(x => x.classList.toggle('active', x.dataset.tab === 'profile'));
  ['foryou', 'community', 'search', 'challenges', 'moderation', 'profile'].forEach(t => { $('tab-' + t).hidden = t !== 'profile'; });
  $('athlete-view').hidden = true;
  loadMyTimeline();
}
function closeFollowsList() {
  if (!currentFollows) { hideFollowsScreen(); return; }
  const ret = currentFollows.returnTo;
  hideFollowsScreen();
  // Voltar volta para onde a pessoa estava: meu perfil, ou o perfil do atleta.
  if (ret === 'mine') showProfileTab();
  else openAthlete(ret);
}

function showMain() {
  $('screen-auth').hidden = true; $('screen-profile').hidden = true; $('screen-main').hidden = false; $('btn-logout').hidden = false; $('btn-bell').hidden = false;
  $('who').textContent = me?.profile ? `${me.profile.name} · ${me.profile.category}` : '';
  loadFeeds();
  loadBellBadge();
  currentFollows = null;
  $('screen-follows').hidden = true;
  $('athlete-view').hidden = true;
  $('my-profile').hidden = false;
  loadMyTimeline();
  if (me?.profile) {
    // Números do lado da foto, que nem o Instagram: treinos, seguidores, seguindo.
    api('/api/athletes/' + me.account.id).then(d => {
      $('my-profile').innerHTML = `<div class="card">
        <div class="profile-top">
          ${me.profile.photo_data ? `<img class="avatar-lg" src="${me.profile.photo_data}" onclick="zoomPhoto(this.src)">` : '<div class="avatar-lg" style="background:#333"></div>'}
          ${followCountsHTML(me.account.id, d.stats.trainings, d.followers_count, d.following_count, 'mine')}
        </div>
        <h3>${esc(me.profile.name)}${verifiedBadge(me.profile)} ${me.profile.nickname ? `“${esc(me.profile.nickname)}”` : ''}</h3><p>${esc(me.profile.category)}</p>${beltHTML(me.profile.belt, me.profile.belt_degree)}${me.profile.bio ? `<p class="bio">“${esc(me.profile.bio)}”</p>` : ''}${locationHTML(me.profile) ? `<p class="muted">📍 ${locationHTML(me.profile)}</p>` : ''}<p>${esc(me.profile.academy)} · Mestre/professor: ${esc(me.profile.professor)}</p><div class="stats"><div><b>${d.stats.streak_weeks || 0}</b>semanas seguidas treinando</div></div><button class="btn-edit-profile" onclick="showProfileForm()">✏️ Editar perfil</button></div>`;
    }).catch(() => {
      $('my-profile').innerHTML = `<div class="card">${me.profile.photo_data ? `<img class="avatar-lg" src="${me.profile.photo_data}" onclick="zoomPhoto(this.src)">` : ''}<h3>${esc(me.profile.name)}${verifiedBadge(me.profile)} ${me.profile.nickname ? `“${esc(me.profile.nickname)}”` : ''}</h3><p>${esc(me.profile.category)}</p>${beltHTML(me.profile.belt, me.profile.belt_degree)}${me.profile.bio ? `<p class="bio">“${esc(me.profile.bio)}”</p>` : ''}${locationHTML(me.profile) ? `<p class="muted">📍 ${locationHTML(me.profile)}</p>` : ''}<p>${esc(me.profile.academy)} · Mestre/professor: ${esc(me.profile.professor)}</p><button class="btn-edit-profile" onclick="showProfileForm()">✏️ Editar perfil</button></div>`;
    });
  }
}
function showProfileForm() {
  $('screen-auth').hidden = true; $('screen-main').hidden = true; $('athlete-view').hidden = true; $('screen-profile').hidden = false;
  // Se a lista de academias não carregou na abertura da página, tenta de novo aqui.
  if (!academies.length) loadAcademies();
  if (me?.profile) {
    const pr = me.profile;
    $('pf-name').value = pr.name; $('pf-nickname').value = pr.nickname || '';
    if (pr.birthdate) { $('pf-birthdate').value = String(pr.birthdate).slice(0, 10); $('pf-category').textContent = 'Categoria IBJJF: ' + categoryFromBirthdate($('pf-birthdate').value); }
    if (pr.belt) $('pf-belt').value = pr.belt;
    $('pf-degree').value = pr.belt_degree ?? 0;
    if (pr.academy_custom) {
      $('pf-academy-search').value = '';
      renderAcademies('');
      $('pf-academy').value = 'Outra academia...';
      $('pf-academy-custom').hidden = false; $('pf-academy-custom').value = pr.academy_custom;
      $('pf-academy-location').hidden = false;
    } else if (pr.academy) {
      $('pf-academy-search').value = pr.academy;
      renderAcademies(pr.academy);
      $('pf-academy').value = pr.academy;
      $('pf-academy-custom').hidden = true;
    }
    $('pf-professor').value = pr.professor || '';
    $('pf-bio').value = pr.bio || '';
    $('pf-country').value = pr.country || '';
    updateCountryFlag();
    $('pf-state').value = pr.state || '';
    $('pf-city').value = pr.city || '';
    updateBeltPreview();
    // Mantém a foto já salva: sem isso, salvar o perfil sem escolher a foto de novo apagava a foto.
    if (pr.photo_data) { $('pf-photo-preview').src = pr.photo_data; $('pf-photo-preview').hidden = false; $('pf-photo-preview').dataset.data = pr.photo_data; }
  }
}
window.showProfileForm = showProfileForm;

document.querySelectorAll('nav button').forEach(b => b.onclick = () => {
  document.querySelectorAll('nav button').forEach(x => x.classList.remove('active')); b.classList.add('active');
  ['foryou', 'community', 'search', 'challenges', 'moderation', 'profile'].forEach(t => { $('tab-' + t).hidden = t !== b.dataset.tab; });
  $('athlete-view').hidden = true;
  $('screen-notifications').hidden = true;
  hideFollowsScreen();
});
$('btn-logout').onclick = async () => { try { await api('/api/auth/logout', { method: 'POST' }); } catch {} token = ''; localStorage.removeItem('bjjcomm_token'); me = null; location.reload(); };

// Auth
$('btn-register').onclick = async () => {
  const btn = $('btn-register');
  if (btn.disabled) return;
  btn.disabled = true;
  try {
    const d = await api('/api/auth/register', { method: 'POST', body: JSON.stringify({ email: $('auth-email').value, password: $('auth-pass').value }) });
    $('auth-msg').textContent = d.message; $('auth-msg').className = 'msg ok'; $('confirm-box').hidden = false;
    if (d.test_code) $('inbox-msg').textContent = 'Código de teste (beta): ' + d.test_code;
  } catch (e) { $('auth-msg').textContent = e.message; }
  finally { btn.disabled = false; }
};
$('btn-login').onclick = async () => {
  try {
    const d = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: $('auth-email').value, password: $('auth-pass').value }) });
    token = d.token; localStorage.setItem('bjjcomm_token', token);
    me = await api('/api/me'); me.account.is_moderator = d.is_moderator;
    if (!me.has_profile) { showProfileForm(); } else showMain();
  } catch (e) {
    $('auth-msg').textContent = e.message;
    if (e.message.includes('Confirme')) $('confirm-box').hidden = false;
  }
};

// Entrar com Google: o botão oficial do Google só aparece quando o
// servidor tem o Client ID configurado (GET /api/config). Quem entra pelo
// Google cai na mesma conta do e-mail — sem código de confirmação.
async function initGoogleButton() {
    try {
          const cfg = await api('/api/config');
          if (!cfg.google_client_id) return;
          let tries = 0;
          const wait = setInterval(() => {
                  tries++;
                  if (tries > 30) { clearInterval(wait); return; }
                  if (!window.google || !google.accounts || !google.accounts.id) return;
                  clearInterval(wait);
                  google.accounts.id.initialize({
                            client_id: cfg.google_client_id,
                            callback: async (resp) => {
                                        try {
                                                      const d = await api('/api/auth/google', { method: 'POST', body: JSON.stringify({ credential: resp.credential }) });
                                                      token = d.token; localStorage.setItem('bjjcomm_token', token);
                                                      me = await api('/api/me'); me.account.is_moderator = d.is_moderator;
                                                      if (!me.has_profile) { showProfileForm(); } else showMain();
                                        } catch (e) { $('auth-msg').textContent = e.message; }
                            }
                  });
                  google.accounts.id.renderButton($('google-btn'), { theme: 'outline', size: 'large', text: 'continue_with', width: 280 });
          }, 300);
    } catch {}
}
initGoogleButton();

$('btn-confirm').onclick = async () => {
  try {
    const d = await api('/api/auth/confirm', { method: 'POST', body: JSON.stringify({ email: $('auth-email').value, code: $('confirm-code').value }) });
    $('auth-msg').textContent = 'E-mail confirmado! Agora entre com sua senha.'; $('auth-msg').className = 'msg ok';
    if (d.is_moderator) $('auth-msg').textContent += ' Você é moderador(a).';
  } catch (e) { $('auth-msg').textContent = e.message + ' Se o código venceu, toque em "Criar conta" de novo (mesmo e-mail e mesma senha) pra receber um código novo.'; }
};
$('btn-inbox').onclick = async () => {
  try { const d = await api(`/api/test-inbox?email=${encodeURIComponent($('auth-email').value)}`); $('inbox-msg').textContent = d.code ? `Código na caixa de teste: ${d.code}` : 'Nenhum código para esse e-mail.'; } catch (e) { $('inbox-msg').textContent = e.message; }
};

// Perfil
$('pf-birthdate').onchange = () => { $('pf-category').textContent = 'Categoria IBJJF: ' + categoryFromBirthdate($('pf-birthdate').value); };
$('pf-belt').onchange = updateBeltPreview; $('pf-degree').oninput = updateBeltPreview;
function showAcademyList() { const b = $('pf-academy-list'); if (b) b.hidden = false; }
function hideAcademyList() { const b = $('pf-academy-list'); if (b) b.hidden = true; }
function pickAcademy(name) {
  const sel = $('pf-academy');
  sel.value = name;
  sel.dispatchEvent(new Event('change'));
  if (name !== 'Outra academia...') $('pf-academy-search').value = name;
  hideAcademyList();
  if (name === 'Outra academia...') $('pf-academy-custom').focus();
}
$('pf-academy-search').oninput = e => { renderAcademies(e.target.value); showAcademyList(); };
$('pf-academy-search').onfocus = () => { renderAcademies($('pf-academy-search').value); showAcademyList(); };
$('pf-academy-list').addEventListener('mousedown', e => {
  const item = e.target.closest('[data-academy]');
  if (item) { e.preventDefault(); pickAcademy(item.dataset.academy); }
});
document.addEventListener('mousedown', e => { if (!e.target.closest('.academy-picker')) hideAcademyList(); });
$('pf-academy').onchange = () => { $('pf-academy-custom').hidden = $('pf-academy').value !== 'Outra academia...'; $('pf-academy-location').hidden = $('pf-academy').value !== 'Outra academia...'; };
// Foto de perfil com moldura de círculo: arrasta para encaixar e aumenta/diminui.
let cropImg = null, cropBase = 1, cropScale = 1, cropX = 0, cropY = 0, cropDrag = null;
const CROP_SIZE = 260;
function cropApply() {
  const img = $('pf-crop-img'); if (!cropImg) return;
  const w = cropImg.width * cropScale, h = cropImg.height * cropScale;
  cropX = Math.min(0, Math.max(CROP_SIZE - w, cropX));
  cropY = Math.min(0, Math.max(CROP_SIZE - h, cropY));
  img.style.width = w + 'px'; img.style.height = h + 'px';
  img.style.left = cropX + 'px'; img.style.top = cropY + 'px';
}
function cropOpen(dataUrl) {
  const img = new Image();
  img.onload = () => {
    cropImg = img; cropBase = Math.max(CROP_SIZE / img.width, CROP_SIZE / img.height);
    cropScale = cropBase; $('pf-crop-zoom').value = '1';
    cropX = (CROP_SIZE - img.width * cropScale) / 2; cropY = (CROP_SIZE - img.height * cropScale) / 2;
    $('pf-crop-img').src = dataUrl; $('pf-cropper').hidden = false; $('pf-photo-preview').hidden = true;
    cropApply();
  };
  img.src = dataUrl;
}
$('pf-crop-wrap').addEventListener('pointerdown', e => { cropDrag = { x: e.clientX - cropX, y: e.clientY - cropY }; $('pf-crop-wrap').setPointerCapture(e.pointerId); });
$('pf-crop-wrap').addEventListener('pointermove', e => { if (!cropDrag) return; cropX = e.clientX - cropDrag.x; cropY = e.clientY - cropDrag.y; cropApply(); });
$('pf-crop-wrap').addEventListener('pointerup', () => { cropDrag = null; });
$('pf-crop-zoom').oninput = e => { cropScale = cropBase * parseFloat(e.target.value); cropApply(); };
$('btn-crop-ok').onclick = () => {
  if (!cropImg) return;
  const k = 512 / CROP_SIZE, cv = document.createElement('canvas'); cv.width = 512; cv.height = 512;
  cv.getContext('2d').drawImage(cropImg, cropX * k, cropY * k, cropImg.width * cropScale * k, cropImg.height * cropScale * k);
  const d = cv.toDataURL('image/jpeg', 0.9);
  $('pf-photo-preview').src = d; $('pf-photo-preview').hidden = false; $('pf-photo-preview').dataset.data = d;
  $('pf-cropper').hidden = true;
};
$('btn-crop-cancel').onclick = () => { $('pf-cropper').hidden = true; $('pf-photo').value = ''; if ($('pf-photo-preview').dataset.data) $('pf-photo-preview').hidden = false; };
$('pf-photo').onchange = async e => { const f = e.target.files[0]; if (!f) return; cropOpen(await fileToDataUrl(f)); };
$('btn-save-profile').onclick = async () => {
  if ($('pf-academy').value === 'Outra academia...' && !$('pf-academy-custom').value.trim()) {
    $('profile-msg').textContent = 'Digite o nome da sua academia.';
    $('profile-msg').className = 'msg';
    return;
  }
  try {
    const d = await api('/api/profile', { method: 'POST', body: JSON.stringify({
      name: $('pf-name').value, nickname: $('pf-nickname').value, birthdate: $('pf-birthdate').value,
      belt: $('pf-belt').value, belt_degree: $('pf-degree').value, academy: $('pf-academy').value,
      academy_custom: $('pf-academy-custom').value, academy_location: $('pf-academy-location').value, professor: $('pf-professor').value,
      bio: $('pf-bio').value, country: $('pf-country').value, state: $('pf-state').value, city: $('pf-city').value,
      photo_data: $('pf-photo-preview').dataset.data || null }) });
    $('profile-msg').textContent = 'Perfil salvo!'; $('profile-msg').className = 'msg ok';
    me = await api('/api/me'); showMain();
  } catch (e) { $('profile-msg').textContent = e.message; }
};

// Post
function updatePostTotal() { $('post-total').textContent = `Total de rolas: ${($('post-rolls').value || 0) * ($('post-minroll').value || 0)} min`; }
$('post-rolls').oninput = updatePostTotal; $('post-minroll').oninput = updatePostTotal; updatePostTotal();
function videoDuration(file) {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.onloadedmetadata = () => { const d = v.duration; URL.revokeObjectURL(v.src); resolve(d); };
    v.onerror = () => reject(new Error('Não consegui ler esse vídeo.'));
    v.src = URL.createObjectURL(file);
  });
}
$('btn-post').onclick = async () => {
  try {
    const f = $('post-photo').files[0]; if (!f) return alert('Escolha a foto ou o vídeo do treino.');
    const body = { note: $('post-note').value, rolls: $('post-rolls').value, minutes_per_roll: $('post-minroll').value, duration_minutes: $('post-duration').value, start_time: $('post-start').value, gi: $('post-gi').value };
      if (f.type.startsWith('video/')) {
        // Vídeo de treino: no máximo 30 segundos, igual ao Strava (regra do Pedro, 2026-12-06).
        const dur = await videoDuration(f);
        if (dur > 31) return alert('O vídeo pode ter no máximo 30 segundos. Escolha um vídeo mais curto.');
        if (f.size > 18 * 1024 * 1024) return alert('Esse vídeo está muito pesado. Tente um vídeo mais curto ou em qualidade menor.');
        body.video_data = await fileToDataUrl(f);
      } else {
        body.photo_data = await photoFileToDataUrl(f);
      }
    await api('/api/posts', { method: 'POST', body: JSON.stringify(body) });
    $('post-msg').textContent = 'Treino postado!'; $('post-msg').className = 'msg ok'; loadFeeds();
  } catch (e) { $('post-msg').textContent = e.message; }
};
$('btn-add-mod').onclick = async () => {
  try { const d = await api('/api/moderation/add', { method: 'POST', body: JSON.stringify({ email: $('mod-email').value }) }); $('mod-msg').textContent = d.message; $('mod-msg').className = 'msg ok'; } catch (e) { $('mod-msg').textContent = e.message; }
};
// Post oficial do BJJComm (só moderador vê o botão): publica no perfil
// oficial, que toda a comunidade segue.
$('btn-official-post').onclick = async () => {
  const btn = $('btn-official-post');
  if (btn.disabled) return;
  btn.disabled = true;
  try {
    const body = { note: $('official-post-text').value };
    const f = $('official-post-photo').files[0];
    if (f) body.photo_data = await photoFileToDataUrl(f);
    await api('/api/moderation/official-posts', { method: 'POST', body: JSON.stringify(body) });
    $('official-post-text').value = ''; $('official-post-photo').value = '';
    $('official-post-msg').textContent = 'Post oficial publicado! Já está no Tatame de todo mundo.';
    $('official-post-msg').className = 'msg ok';
    loadFeeds();
  } catch (e) { $('official-post-msg').textContent = e.message; $('official-post-msg').className = 'msg'; }
  finally { btn.disabled = false; }
};

// Init
(async () => {
  populateCountries();
  $('pf-country').onchange = updateCountryFlag;
  updateCountryFlag();
  await loadAcademies();
  if (token) {
    try { me = await api('/api/me'); if (!me.has_profile) showProfileForm(); else showMain(); } catch { /* mantém o login salvo; uma falha passageira (ex.: atualização no ar) não desloga */ }
  }
})();
