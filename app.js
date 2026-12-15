import { createStore } from './store.js';

// ---------- Constantes ----------
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS = ['S', 'H', 'D', 'C'];
const SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };
const EMOJIS = ['😎', '🤠', '🥳', '😈', '👽', '🤖', '🦊', '🐸', '🐼', '🐯', '🦄', '🐙', '🍕', '🌵', '🔥', '⚡', '🍺', '🎸'];
const DECK_PRESETS = [13, 26, 52, 104, 0]; // 0 = ilimitado
const MIN_PLAYERS = 2;

// type: 'text' (só mostra a regra) | 'distribute' (quem tirou escolhe quem bebe)
// keep: a carta fica na mão de quem tirou e só tem efeito quando ela for usada/descartada
const DEFAULT_RULES = {
  A: { title: 'Distribua 1 shot', desc: 'Escolha qualquer pessoa para beber 1 shot.', type: 'distribute', shots: 1, keep: false },
  2: { title: 'Distribua 2 shots', desc: 'Distribua 2 shots entre as pessoas da mesa.', type: 'distribute', shots: 2, keep: false },
  3: { title: 'Distribua 3 shots', desc: 'Distribua 3 shots entre as pessoas da mesa.', type: 'distribute', shots: 3, keep: false },
  4: { title: 'Jogo da memória', desc: 'Quem tirou fala uma palavra; cada um repete a sequência e adiciona outra. Quem errar bebe.', type: 'text', shots: 1, keep: false },
  5: { title: 'Jogo do dedo', desc: 'Quem tirou põe o dedo na mesa discretamente. O último a perceber e colocar o dedo bebe.', type: 'text', shots: 1, keep: false },
  6: { title: 'Ida ao banheiro', desc: 'Guarde esta carta. Para ir ao banheiro, descarte-a. Sem ela, nada de banheiro!', type: 'text', shots: 1, keep: true },
  7: { title: 'Tin ten ton, bicho bebe ou stop', desc: 'Quem tirou escolhe um dos jogos. Quem errar bebe.', type: 'text', shots: 1, keep: false },
  8: { title: 'Crie uma regra', desc: 'Invente uma regra para todos. Ela vale até chegar de novo a sua vez.', type: 'text', shots: 1, keep: false, ruleCard: true, rounds: 1 },
  9: { title: 'Eu nunca', desc: 'Sugestão (edite!): fale algo que nunca fez. Quem já fez bebe.', type: 'text', shots: 1, keep: false },
  10: { title: 'Todos bebem', desc: 'Sugestão (edite!): saúde! A mesa inteira bebe.', type: 'text', shots: 1, keep: false },
  J: { title: 'Homens bebem', desc: 'Sugestão (edite!)', type: 'text', shots: 1, keep: false },
  Q: { title: 'Mulheres bebem', desc: 'Sugestão (edite!)', type: 'text', shots: 1, keep: false },
  K: { title: 'Cachoeira', desc: 'Sugestão (edite!): todos começam a beber; só para quando quem está à sua direita parar.', type: 'text', shots: 1, keep: false },
};

// ---------- Utilidades ----------
const app = document.getElementById('app');
const modalRoot = document.getElementById('modal-root');
const toastsEl = document.getElementById('toasts');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const rand = (alphabet, n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => alphabet[b % alphabet.length]).join('');
const uid = (n = 8) => rand('abcdefghijkmnpqrstuvwxyz23456789', n);
const roomCode = () => rand('ABCDEFGHJKLMNPQRSTUVWXYZ', 4);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const shotsTxt = (n) => `${n} shot${n === 1 ? '' : 's'}`;
const vibrate = (p) => navigator.vibrate && navigator.vibrate(p);
const clone = (o) => JSON.parse(JSON.stringify(o));

function shuffledDeck() {
  const d = [];
  for (const r of RANKS) for (const s of SUITS) d.push(r + '|' + s);
  for (let i = d.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}
function buildDeck(n) {
  if (!n) return shuffledDeck();
  let d = [];
  while (d.length < n) d = d.concat(shuffledDeck());
  return d.slice(0, n);
}

function cardHTML(c, size = '', extra = '') {
  const red = c.suit === 'H' || c.suit === 'D';
  const s = SUIT[c.suit];
  return `<div class="card ${size} ${red ? 'red' : ''} ${extra}">
    <span class="cr tl">${c.rank}<br>${s}</span><span class="cs">${s}</span><span class="cr br">${c.rank}<br>${s}</span>
  </div>`;
}
const rankBadge = (r) => `<span class="rank-badge">${r}</span>`;

function toast(html, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.innerHTML = html;
  toastsEl.appendChild(el);
  const ms = kind === 'big' ? 3800 : 2400;
  setTimeout(() => el.classList.add('out'), ms);
  setTimeout(() => el.remove(), ms + 400);
}

// ---------- Estado global ----------
let store, me;
let code = null;
let state = null;
let unsub = null;
let stopPresence = null;
let lastLogId = null;
let lastCardUid = null;
let lastTurnPid = null;
let modalKind = null;
let distributeCtx = null;
let photos = {}; // selfies da sala atual (só em memória)
let unsubPhotos = null;
let pendingPhoto = null; // selfie tirada na tela inicial, antes de entrar
let lastTouch = 0;
const STALE_MS = 12 * 3600e3; // sala sem atividade por 12h é considerada abandonada e apagada
let ruleCtx = null;

function normalize(s) {
  if (!s) return null;
  s.players ||= {};
  s.order ||= [];
  s.deck ||= [];
  s.hands ||= {};
  s.log ||= [];
  s.activeRules ||= [];
  s.settings ||= {};
  s.settings.deckSize ??= 52;
  s.settings.rules ||= {};
  for (const r of RANKS) s.settings.rules[r] = { ...DEFAULT_RULES[r], ...(s.settings.rules[r] || {}) };
  // nós "fantasma" (ex.: presença gravada depois de sair) não são jogadores
  for (const pid of Object.keys(s.players)) if (!s.players[pid].name) delete s.players[pid];
  s.order = s.order.filter((pid) => s.players[pid]);
  s.turn = s.order.length ? (s.turn || 0) % s.order.length : 0;
  return s;
}

const turnPid = (s) => (s.order.length ? s.order[(s.turn || 0) % s.order.length] : null);
const pname = (pid, s = state) => s.players[pid]?.name || 'Alguém';
function advance(s) {
  if (!s.order.length) return;
  s.turn = ((s.turn || 0) + 1) % s.order.length;
  expireRules(s);
}
// Regras criadas por "carta regra" acabam quando chega de novo a vez de quem criou
// (ou depois de N voltas, se a carta estiver configurada assim).
function expireRules(s) {
  const pid = turnPid(s);
  s.activeRules = s.activeRules.filter((r) => {
    if (r.by !== pid) return true;
    r.roundsLeft = (r.roundsLeft || 1) - 1;
    if (r.roundsLeft > 0) return true;
    addLog(s, `Acabou a regra de ${pname(pid, s)}: “${r.text}”`, 'rule-end', { by: pid });
    return false;
  });
}
function addLog(s, text, kind = 'info', extra = {}) {
  s.seq = (s.seq || 0) + 1;
  s.log.push({ id: s.seq, text, kind, by: extra.by || null, to: extra.to || null, at: Date.now() });
  if (s.log.length > 60) s.log = s.log.slice(-60);
}
function newPlayer(name) {
  return { name, emoji: pick(EMOJIS), joinedAt: Date.now(), online: true, taken: 0, given: 0, drawn: 0 };
}
function removePlayer(s, pid) {
  const i = s.order.indexOf(pid);
  if (i >= 0) {
    s.order.splice(i, 1);
    if (i < s.turn) s.turn--;
    s.turn = s.order.length ? s.turn % s.order.length : 0;
  }
  if (s.current && s.current.by === pid && s.current.pending) s.current.pending = false;
  delete s.players[pid];
  delete s.hands[pid];
  s.activeRules = s.activeRules.filter((r) => r.by !== pid);
  if (s.hostId === pid) s.hostId = s.order[0] || null;
}

// Executa uma alteração atômica na sala. fn devolve false para cancelar, null para apagar a sala.
async function act(fn) {
  if (!code) return false;
  const c = code;
  let deleted = false;
  try {
    const ok = await store.transact(c, (cur) => {
      const s = normalize(cur);
      const r = fn(s);
      deleted = r === null;
      if (r === false) return undefined;
      if (r === null) return null;
      s.lastActive = Date.now();
      return s;
    });
    if (ok && !deleted && Date.now() - lastTouch > 10 * 60e3) {
      lastTouch = Date.now();
      store.touch(c).catch(() => {});
    }
    return ok;
  } catch (e) {
    console.error(e);
    toast('⚠️ Erro de conexão. Tente de novo.');
    return false;
  }
}

// ---------- Inicialização ----------
init();

async function init() {
  try {
    store = await createStore();
  } catch (e) {
    console.error(e);
    app.innerHTML = '<div class="loading">Não foi possível conectar ao servidor. Verifique a internet e recarregue.</div>';
    return;
  }
  const storage = store.mode === 'local' ? sessionStorage : localStorage; // local: cada aba é um jogador
  me = storage.getItem('sueca_pid');
  if (!me) storage.setItem('sueca_pid', (me = uid(10)));

  sweepOldRooms();
  const sala = (new URLSearchParams(location.search).get('sala') || '').toUpperCase();
  if (sala) {
    const room = normalize(await store.get(sala));
    if (room && room.players[me]) return enterRoom(sala);
    return renderHome(sala, room ? '' : 'Sala não encontrada.');
  }
  renderHome();
}

// Apaga salas abandonadas (sem atividade há mais de 12h) e as selfies delas.
async function sweepOldRooms() {
  try {
    const cutoff = Date.now() - STALE_MS - 3600e3;
    for (const c of await store.staleRooms(cutoff)) {
      await store.transact(c, (cur) => ((cur.lastActive || cur.createdAt || 0) < cutoff ? null : undefined));
      const still = await store.get(c);
      if (still) await store.touch(c, still.lastActive || Date.now());
      else await destroyRoomData(c);
    }
  } catch (e) {
    console.warn('Limpeza de salas antigas não rodou:', e);
  }
}

function destroyRoomData(c) {
  return Promise.all([store.removePhotos(c), store.removeIndex(c)]);
}

function enterRoom(c) {
  code = c;
  lastLogId = null;
  lastCardUid = null;
  lastTurnPid = null;
  localStorage.setItem('sueca_last', c);
  history.replaceState(null, '', '?sala=' + c);
  unsub && unsub();
  unsub = store.subscribe(c, onState);
  stopPresence = store.presence(c, me);
  photos = {};
  unsubPhotos && unsubPhotos();
  unsubPhotos = store.subscribePhotos(c, (v) => {
    photos = v || {};
    if (state && code === c) render();
  });
  lastTouch = Date.now();
  store.touch(c).catch(() => {});
  if (pendingPhoto) {
    store.setPhoto(c, me, pendingPhoto).catch(() => toast('Não deu para enviar a selfie.'));
    pendingPhoto = null;
  }
}

function leaveLocal() {
  unsub && unsub();
  stopPresence && stopPresence();
  unsubPhotos && unsubPhotos();
  unsub = stopPresence = unsubPhotos = null;
  photos = {};
  code = null;
  state = null;
  localStorage.removeItem('sueca_last');
  history.replaceState(null, '', location.pathname);
  closeModal();
}

function onState(v) {
  if (!code) return;
  state = normalize(v);
  if (!state || !state.players[me]) {
    leaveLocal();
    renderHome('', state ? 'Você foi removido da sala.' : 'A sala foi fechada.');
    return;
  }
  handleEvents();
  if (modalKind === 'config' && state.status !== 'lobby') closeModal();
  render();
}

function handleEvents() {
  const s = state;
  const maxId = s.log.length ? s.log[s.log.length - 1].id : s.seq || 0;
  if (lastLogId !== null) for (const e of s.log) if (e.id > lastLogId) onEvent(e);
  lastLogId = maxId;

  const mustAct = s.status === 'playing' && s.current?.pending && s.current.by === me;
  const pk = s.current?.pendingKind || 'distribute';
  if (mustAct && pk === 'distribute' && modalKind !== 'distribute') openDistribute(s.current.rank, null);
  if (mustAct && pk === 'rule' && modalKind !== 'rule-input') openRuleInput(s.current.rank, null);
  if (modalKind === 'distribute' && distributeCtx && !distributeCtx.fromHand && !(mustAct && pk === 'distribute')) closeModal();
  if (modalKind === 'rule-input' && ruleCtx && !ruleCtx.fromHand && !(mustAct && pk === 'rule')) closeModal();

  const tp = s.status === 'playing' ? turnPid(s) : null;
  if (tp === me && lastTurnPid !== me && !s.current?.pending) vibrate(120);
  lastTurnPid = tp;
}

function onEvent(e) {
  if (e.kind === 'shots') {
    const mine = e.to && e.to[me];
    if (mine) {
      const from = e.by === me ? 'Você mandou' : `${esc(pname(e.by))} mandou`;
      toast(`<div class="toast-emoji">🥃</div><b>${from} ${shotsTxt(mine)} pra você!</b>`, 'big');
      vibrate([120, 60, 120]);
    } else if (e.by !== me) toast(esc(e.text));
  } else if (e.kind === 'rule') {
    if (e.by !== me) { toast('📌 ' + esc(e.text), 'big'); vibrate(80); }
  } else if (e.kind === 'rule-end') {
    toast('⌛ ' + esc(e.text));
  } else if (e.kind === 'use') {
    toast('🃏 ' + esc(e.text), e.by === me ? '' : 'big');
  } else if (e.kind === 'join' || e.kind === 'leave' || e.kind === 'host') {
    if (e.by !== me) toast(esc(e.text));
  }
}

// ---------- Ações ----------
async function createRoom(name) {
  const saved = JSON.parse(localStorage.getItem('sueca_settings') || 'null');
  for (let i = 0; i < 6; i++) {
    const c = roomCode();
    const data = {
      code: c,
      hostId: me,
      createdAt: Date.now(),
      lastActive: Date.now(),
      status: 'lobby',
      settings: saved || { deckSize: 52, rules: DEFAULT_RULES },
      players: { [me]: newPlayer(name) },
      order: [me],
      turn: 0,
      seq: 0,
      log: [],
    };
    if (await store.create(c, data)) return enterRoom(c);
  }
  toast('Não foi possível criar a sala. Tente de novo.');
}

async function joinRoom(c, name) {
  const room = normalize(await store.get(c));
  if (!room) return renderHome(c, 'Sala não encontrada. Confira o código.');
  code = c;
  const ok = await act((s) => {
    if (s.players[me]) {
      s.players[me].name = name;
      return;
    }
    s.players[me] = newPlayer(name);
    s.order.push(me);
    addLog(s, `${name} entrou na sala`, 'join', { by: me });
  });
  if (!ok) {
    code = null;
    return renderHome(c, 'Não foi possível entrar na sala.');
  }
  enterRoom(c);
}

function startGame() {
  act((s) => {
    if (s.hostId !== me || s.status !== 'lobby' || s.order.length < MIN_PLAYERS) return false;
    s.status = 'playing';
    s.deck = buildDeck(s.settings.deckSize);
    s.drawnCount = 0;
    s.current = null;
    s.turn = 0;
    s.hands = {};
    s.activeRules = [];
    for (const p of Object.values(s.players)) Object.assign(p, { taken: 0, given: 0, drawn: 0 });
    addLog(s, 'A brincadeira começou!', 'start');
  });
}

function drawCard() {
  act((s) => {
    if (s.status !== 'playing' || turnPid(s) !== me || s.current?.pending) return false;
    if (!s.deck.length) {
      if (s.settings.deckSize) return false;
      s.deck = shuffledDeck(); // ilimitado: reembaralha
    }
    const [rank, suit] = s.deck.pop().split('|');
    const rule = s.settings.rules[rank];
    const cuid = uid(6);
    const kept = !!rule.keep;
    const pendingKind = kept ? null : rule.ruleCard ? 'rule' : rule.type === 'distribute' ? 'distribute' : null;
    const pending = !!pendingKind;
    s.current = { uid: cuid, rank, suit, by: me, at: Date.now(), pending, pendingKind, kept };
    s.drawnCount = (s.drawnCount || 0) + 1;
    s.players[me].drawn = (s.players[me].drawn || 0) + 1;
    if (kept) {
      s.hands[me] ||= {};
      s.hands[me][cuid] = { rank, suit, at: Date.now() };
    }
    addLog(s, `${pname(me, s)} tirou ${rank}${SUIT[suit]}: ${rule.title}${kept ? ' (guardou na mão)' : ''}`, 'draw', { by: me });
    if (!pending) advance(s);
  });
}

function distribute(alloc, fromHandUid) {
  return act((s) => {
    if (s.status !== 'playing') return false;
    let card;
    if (fromHandUid) {
      card = s.hands[me]?.[fromHandUid];
      if (!card) return false;
      delete s.hands[me][fromHandUid];
    } else {
      if (!s.current?.pending || s.current.by !== me || (s.current.pendingKind || 'distribute') !== 'distribute') return false;
      card = s.current;
      s.current.pending = false;
      advance(s);
    }
    const to = {};
    let total = 0;
    for (const [pid, n] of Object.entries(alloc)) {
      if (n > 0 && s.players[pid]) {
        to[pid] = n;
        s.players[pid].taken = (s.players[pid].taken || 0) + n;
        total += n;
      }
    }
    s.players[me].given = (s.players[me].given || 0) + total;
    const names = Object.entries(to).map(([p, n]) => `${pname(p, s)} (${n})`).join(', ');
    const via = fromHandUid ? ` usando o ${card.rank}${SUIT[card.suit]}` : '';
    addLog(s, `${pname(me, s)} mandou ${shotsTxt(total)}${via} para ${names}`, 'shots', { by: me, to });
  });
}

function useCard(cuid) {
  const c = state.hands[me]?.[cuid];
  if (!c) return closeModal();
  const rule = state.settings.rules[c.rank];
  if (rule.ruleCard) return openRuleInput(c.rank, cuid);
  if (rule.type === 'distribute') return openDistribute(c.rank, cuid);
  closeModal();
  act((s) => {
    const card = s.hands[me]?.[cuid];
    if (!card || s.status !== 'playing') return false;
    delete s.hands[me][cuid];
    addLog(s, `${pname(me, s)} usou o ${card.rank}${SUIT[card.suit]}: ${s.settings.rules[card.rank].title}`, 'use', { by: me });
  });
}

function skipTurn() {
  act((s) => {
    if (s.hostId !== me || s.status !== 'playing') return false;
    const skipped = s.current?.pending ? s.current.by : turnPid(s);
    if (s.current?.pending) s.current.pending = false;
    advance(s);
    addLog(s, `O host pulou a vez de ${pname(skipped, s)}`, 'host', { by: me });
  });
}

function createRule(text, fromHandUid) {
  return act((s) => {
    if (s.status !== 'playing') return false;
    let card;
    if (fromHandUid) {
      card = s.hands[me]?.[fromHandUid];
      if (!card) return false;
      delete s.hands[me][fromHandUid];
    } else {
      if (!s.current?.pending || s.current.pendingKind !== 'rule' || s.current.by !== me) return false;
      card = s.current;
      s.current.pending = false;
    }
    const rounds = Math.max(1, s.settings.rules[card.rank].rounds | 0 || 1);
    s.activeRules.push({ id: uid(6), text, by: me, rank: card.rank, suit: card.suit, rounds, roundsLeft: rounds, at: Date.now() });
    addLog(s, `${pname(me, s)} criou uma regra: “${text}”`, 'rule', { by: me });
    if (!fromHandUid) advance(s);
  });
}

function endRule(id) {
  act((s) => {
    const r = s.activeRules.find((x) => x.id === id);
    if (!r || (s.hostId !== me && r.by !== me)) return false;
    s.activeRules = s.activeRules.filter((x) => x.id !== id);
    addLog(s, `Regra encerrada: “${r.text}”`, 'rule-end', { by: me });
  });
}

function endGame() {
  act((s) => {
    if (s.hostId !== me) return false;
    s.status = 'ended';
    if (s.current) s.current.pending = false;
    addLog(s, 'O host encerrou a brincadeira', 'end', { by: me });
  });
}

function backToLobby() {
  act((s) => {
    if (s.hostId !== me) return false;
    s.status = 'lobby';
    s.current = null;
    s.deck = [];
    s.hands = {};
    s.activeRules = [];
    s.log = [];
    for (const p of Object.values(s.players)) Object.assign(p, { taken: 0, given: 0, drawn: 0 });
  });
}

function kick(pid) {
  act((s) => {
    if (s.hostId !== me || pid === me || !s.players[pid]) return false;
    const n = pname(pid, s);
    removePlayer(s, pid);
    addLog(s, `${n} foi removido da sala`, 'leave', { by: me });
  }).then((ok) => ok && store.setPhoto(state.code, pid, null).catch(() => {}));
}

function makeHost(pid) {
  act((s) => {
    if (s.hostId !== me || !s.players[pid]) return false;
    s.hostId = pid;
    addLog(s, `${pname(pid, s)} agora é o host`, 'host', { by: me });
  });
}

async function leaveRoom() {
  const c = code;
  stopPresence && stopPresence();
  stopPresence = null;
  let last = false;
  await act((s) => {
    const n = pname(me, s);
    removePlayer(s, me);
    last = !s.order.length;
    if (last) return null; // última pessoa: apaga a sala
    addLog(s, `${n} saiu da sala`, 'leave', { by: me });
  });
  await (last ? destroyRoomData(c) : store.setPhoto(c, me, null)).catch(() => {});
  leaveLocal();
  renderHome();
}

// Host fecha a sala para todos: apaga a sala, as selfies e o índice.
async function closeRoom() {
  const c = code;
  stopPresence && stopPresence();
  stopPresence = null;
  const ok = await act((s) => (s.hostId === me ? null : false));
  if (!ok) {
    stopPresence = store.presence(c, me);
    return toast('Não deu para fechar a sala.');
  }
  await destroyRoomData(c).catch(() => {});
  leaveLocal();
  renderHome('', 'Sala fechada. A sala e as fotos foram apagadas.');
}

// ---------- Selfie ----------
const isPhoto = (v) => typeof v === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(v);

function avatar(pid, cls = 'avatar') {
  const ph = photos[pid];
  if (isPhoto(ph)) return `<img class="${cls} photo" src="${ph}" alt="" />`;
  return `<span class="${cls}">${state?.players[pid]?.emoji || '🙂'}</span>`;
}

// Abre a câmera frontal (no celular) ou o seletor de arquivo e devolve uma foto pequena e quadrada.
function pickSelfie() {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.setAttribute('capture', 'user');
    inp.hidden = true;
    document.body.appendChild(inp);
    inp.onchange = async () => {
      const file = inp.files[0];
      inp.remove();
      if (!file) return resolve(null);
      try {
        resolve(await shrinkPhoto(file));
      } catch {
        toast('Não deu para usar essa foto.');
        resolve(null);
      }
    };
    inp.click();
  });
}

async function shrinkPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, err) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = err;
      i.src = url;
    });
    const size = 192;
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    const m = Math.min(w, h);
    const c = document.createElement('canvas');
    c.width = c.height = size;
    c.getContext('2d').drawImage(img, (w - m) / 2, (h - m) / 2, m, m, 0, 0, size, size);
    return c.toDataURL('image/jpeg', 0.75);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function selfieRowHTML() {
  return `<div class="selfie-row">
    <button class="selfie-btn" data-act="home-selfie" aria-label="Tirar selfie">${pendingPhoto ? `<img src="${pendingPhoto}" alt="" />` : '📷'}</button>
    <div class="grow small">${
      pendingPhoto
        ? '<b>Selfie pronta!</b> Vai ser seu avatar nesta sala e é apagada quando a sala fechar.'
        : '<b>Tirar selfie</b> (opcional): vira seu avatar e é apagada quando a sala fechar.'
    }</div>
    ${pendingPhoto ? '<button class="btn small ghost" data-act="home-selfie-clear" aria-label="Remover selfie">✕</button>' : ''}
  </div>`;
}

function openAvatarMenu() {
  const has = isPhoto(photos[me]);
  openSheet('avatar', `
    <div class="center">${avatar(me, 'avatar xl')}</div>
    <h2 class="center">Seu avatar</h2>
    <p class="muted center small">A selfie fica só nesta sala e é apagada quando a sala fechar.</p>
    <button class="btn primary block" data-act="selfie">📷 ${has ? 'Tirar outra selfie' : 'Tirar selfie'}</button>
    ${has ? '<button class="btn block" data-act="selfie-remove">🗑️ Remover foto</button>' : ''}
    <button class="btn block" data-act="emoji">🔄 Trocar emoji${has ? ' (aparece sem foto)' : ''}</button>
    <button class="btn ghost block" data-act="close">Fechar</button>`);
}

function saveSettings(settings) {
  localStorage.setItem('sueca_settings', JSON.stringify(settings));
  act((s) => {
    if (s.hostId !== me || s.status !== 'lobby') return false;
    s.settings = settings;
  });
}

function cyclEmoji() {
  act((s) => {
    const p = s.players[me];
    p.emoji = EMOJIS[(EMOJIS.indexOf(p.emoji) + 1) % EMOJIS.length];
  });
}

async function share() {
  const url = `${location.origin}${location.pathname}?sala=${code}`;
  const text = `Bora jogar Sueca! Sala ${code}`;
  if (navigator.share) {
    try {
      await navigator.share({ title: 'Sueca', text, url });
    } catch {}
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    toast('🔗 Link copiado!');
  } catch {
    prompt('Copie o link da sala:', url);
  }
}

// ---------- Telas ----------
function renderHome(prefill = '', msg = '') {
  closeModal();
  const name = localStorage.getItem('sueca_name') || '';
  const last = localStorage.getItem('sueca_last');
  app.innerHTML = `
  <div class="screen home">
    <div class="hero">
      <div class="fan">
        ${cardHTML({ rank: 'A', suit: 'S' }, 'md', 'f1')}${cardHTML({ rank: '6', suit: 'H' }, 'md', 'f2')}${cardHTML({ rank: 'K', suit: 'D' }, 'md', 'f3')}
      </div>
      <h1>Sueca</h1>
      <p class="muted">O jogo de cartas com desafios</p>
    </div>
    ${msg ? `<div class="alert">${esc(msg)}</div>` : ''}
    <div class="panel">
      <label for="name">Seu nome</label>
      <input id="name" maxlength="16" autocomplete="nickname" placeholder="Como te chamam?" value="${esc(name)}" />
      ${selfieRowHTML()}
      ${
        prefill
          ? `<button class="btn primary block mt" data-act="join">Entrar na sala ${esc(prefill)}</button>
             <input id="code" type="hidden" value="${esc(prefill)}" />
             <button class="btn ghost block" data-act="home-reset">Criar outra sala</button>`
          : `<button class="btn primary block mt" data-act="create">Criar sala</button>
             <div class="or"><span>ou entre numa sala</span></div>
             <div class="row">
               <input id="code" maxlength="4" placeholder="CÓDIGO" autocapitalize="characters" autocomplete="off" class="code-input" />
               <button class="btn" data-act="join">Entrar</button>
             </div>`
      }
    </div>
    ${last && !prefill ? `<button class="btn ghost block" data-act="rejoin" data-code="${esc(last)}">↩ Voltar para a sala ${esc(last)}</button>` : ''}
    ${store.mode === 'local' ? '<p class="local-note">Modo local de teste: abra outras abas neste navegador para simular jogadores. Configure o Firebase para jogar entre celulares.</p>' : ''}
  </div>`;
}

function render() {
  if (!state) return;
  if (state.status === 'lobby') renderLobby();
  else if (state.status === 'playing') renderGame();
  else renderEnded();
}

const deckLabel = (n) => (n ? `${n} cartas` : 'Cartas ilimitadas');

function rulesList(s) {
  return RANKS.map((r) => {
    const rule = s.settings.rules[r];
    return `<div class="rule-row">${rankBadge(r)}<div class="rule-row-main"><b>${esc(rule.title)}</b>
      <div class="tags">${rule.type === 'distribute' ? `<span class="tag">🥃 distribui ${rule.shots}</span>` : ''}${rule.keep ? '<span class="tag gold">🃏 fica na mão</span>' : ''}${rule.ruleCard ? '<span class="tag">📌 carta regra</span>' : ''}</div></div></div>`;
  }).join('');
}

function renderLobby() {
  const s = state;
  const isHost = s.hostId === me;
  const enough = s.order.length >= MIN_PLAYERS;
  app.innerHTML = `
  <div class="screen lobby">
    <header class="topbar">
      <div class="code-pill">Sala <b>${s.code}</b></div><div class="spacer"></div>
      <button class="btn small ghost" data-act="leave">Sair</button>
    </header>
    <div class="invite">
      <div class="muted small-caps">Código da sala</div>
      <div class="big-code">${s.code}</div>
      <button class="btn block" data-act="share">🔗 Convidar pessoas</button>
    </div>
    <section class="panel">
      <h3>Jogadores <span class="muted">(${s.order.length})</span></h3>
      ${s.order.map((pid) => {
        const p = s.players[pid];
        return `<div class="player-row">
          ${pid === me ? `<button class="avatar-btn" data-act="avatar-menu" aria-label="Mudar avatar">${avatar(pid)}<span class="cam">📷</span></button>` : avatar(pid)}
          <div class="grow">${esc(p.name)}${pid === me ? ' <span class="muted">(você)</span>' : ''}${pid === s.hostId ? ' 👑' : ''}</div>
          ${p.online === false ? '<span class="tag">offline</span>' : ''}
        </div>`;
      }).join('')}
      ${s.order.length === 1 ? '<p class="muted small">Toque em “Convidar pessoas” e mande o link no grupo.</p>' : ''}
    </section>
    <section class="panel">
      <h3>Regras <span class="muted">· ${deckLabel(s.settings.deckSize)}</span></h3>
      ${rulesList(s)}
      ${isHost ? '<button class="btn block mt" data-act="config">✏️ Editar regras e baralho</button>' : ''}
    </section>
    <div class="bottom-bar">
      ${
        isHost
          ? `<button class="btn primary block" data-act="start" ${enough ? '' : 'disabled'}>${enough ? 'Começar a brincadeira' : `Aguardando jogadores (mín. ${MIN_PLAYERS})`}</button>
             <button class="btn ghost block" data-act="close-room">🗑️ Fechar sala</button>`
          : `<div class="waiting">Aguardando ${esc(pname(s.hostId))} começar…</div>`
      }
    </div>
  </div>`;
}

function activeRulesHTML(s, isHost) {
  if (!s.activeRules.length) return '';
  return `<section class="active-rules">${s.activeRules.map((r) => {
    const turn = r.by === me ? 'a sua vez' : `a vez de ${esc(pname(r.by))}`;
    const end = r.roundsLeft > 1 ? `Faltam ${r.roundsLeft} voltas: acaba quando chegar ${turn}` : `Acaba quando chegar ${turn}`;
    return `<div class="arule">
      <div class="arule-head"><span>📌 Regra ativa · ${esc(pname(r.by))} (${r.rank}${SUIT[r.suit]})</span>
        ${isHost || r.by === me ? `<button class="arule-x" data-act="end-rule" data-id="${r.id}" aria-label="Encerrar regra">✕</button>` : ''}</div>
      <div class="arule-text">${esc(r.text)}</div>
      <div class="arule-foot">⏳ ${end}</div>
    </div>`;
  }).join('')}</section>`;
}

function playerChip(pid, tp) {
  const p = state.players[pid];
  const kept = Object.keys(state.hands[pid] || {}).length;
  return `<div class="pchip ${pid === tp ? 'turn' : ''} ${pid === me ? 'me' : ''} ${p.online === false ? 'off' : ''}">
    <div class="pav">${avatar(pid, 'avatar sm')}</div>
    <div class="pname">${esc(p.name)}${pid === state.hostId ? ' 👑' : ''}</div>
    <div class="pstats">🥃 ${p.taken || 0}${kept ? ` · 🃏 ${kept}` : ''}</div>
  </div>`;
}

function renderGame() {
  const s = state;
  const tp = turnPid(s);
  const cur = s.current;
  const pending = !!cur?.pending;
  const limited = !!s.settings.deckSize;
  const deckEmpty = limited && !s.deck.length;
  const canDraw = tp === me && !pending && !deckEmpty;
  const isHost = s.hostId === me;
  const rule = cur ? s.settings.rules[cur.rank] : null;
  const hand = Object.entries(s.hands[me] || {}).sort((a, b) => a[1].at - b[1].at);

  let status;
  if (pending && cur.pendingKind === 'rule') status = cur.by === me ? '✍️ Escreva sua regra!' : `✍️ <b>${esc(pname(cur.by))}</b> está criando uma regra…`;
  else if (pending) status = cur.by === me ? '🥃 Distribua seus shots!' : `🥃 <b>${esc(pname(cur.by))}</b> está distribuindo shots…`;
  else if (deckEmpty) status = `<b>Acabaram as cartas!</b> ${isHost ? 'Encerre pelo menu ☰.' : 'Aguardando o host encerrar.'}`;
  else if (tp === me) status = '<b>Sua vez!</b> Toque no baralho';
  else status = `Vez de <b>${esc(pname(tp))}</b>`;

  const flip = cur && cur.uid !== lastCardUid ? 'flip-in' : '';
  if (cur) lastCardUid = cur.uid;

  app.innerHTML = `
  <div class="screen game">
    <header class="topbar">
      <div class="code-pill">Sala <b>${s.code}</b></div>
      <div class="spacer"></div>
      <div class="counter" title="Cartas restantes">🂠 ${limited ? `${s.deck.length}/${s.settings.deckSize}` : '∞'}</div>
      <button class="icon-btn" data-act="menu" aria-label="Menu">☰</button>
    </header>
    <div class="players-strip">${s.order.map((pid) => playerChip(pid, tp)).join('')}</div>
    ${activeRulesHTML(s, isHost)}

    <main class="table">
      <div class="table-cards">
        <button class="deck ${canDraw ? 'can-draw' : ''} ${deckEmpty ? 'empty' : ''}" data-act="draw" ${canDraw ? '' : 'disabled'} aria-label="Tirar carta">
          <div class="card back lg"></div><div class="card back lg"></div><div class="card back lg"></div>
          ${canDraw ? '<span class="tap-hint">Toque!</span>' : ''}
        </button>
        <div class="current">${cur ? cardHTML(cur, 'lg', flip) : '<div class="card lg placeholder"></div>'}</div>
      </div>
      ${
        cur
          ? `<div class="rule-panel ${flip ? 'pop-in' : ''}">
              <div class="rule-by">${esc(pname(cur.by))} tirou ${cur.rank}${SUIT[cur.suit]}</div>
              <h2>${esc(rule.title)}</h2>
              ${rule.desc ? `<p>${esc(rule.desc)}</p>` : ''}
              ${cur.kept ? `<div class="tag gold">🃏 Ficou na mão de ${cur.by === me ? 'você' : esc(pname(cur.by))}</div>` : ''}
            </div>`
          : '<div class="rule-panel muted">Ninguém tirou carta ainda.</div>'
      }
    </main>

    <div class="status ${tp === me && !pending ? 'mine' : ''}">${status}</div>

    <section class="hand">
      <div class="hand-title">Sua mão ${hand.length ? `<span class="muted">· toque para usar</span>` : '<span class="muted">· vazia</span>'}</div>
      <div class="hand-cards">
        ${hand.map(([id, c]) => `<button class="hand-card" data-act="handcard" data-id="${id}">${cardHTML(c, 'sm')}<span>${esc(s.settings.rules[c.rank].title)}</span></button>`).join('')}
      </div>
    </section>
  </div>`;
}

function renderEnded() {
  const s = state;
  const isHost = s.hostId === me;
  const ranking = [...s.order].sort((a, b) => (s.players[b].taken || 0) - (s.players[a].taken || 0));
  const medal = ['🥇', '🥈', '🥉'];
  app.innerHTML = `
  <div class="screen ended">
    <div class="hero"><div class="big-emoji">🏁</div><h1>Fim de jogo!</h1>
      <p class="muted">${s.drawnCount || 0} cartas tiradas</p></div>
    <section class="panel">
      <h3>Quem mais bebeu</h3>
      <div class="rank-head"><span></span><span>🥃 bebeu</span><span>🎯 mandou</span><span>🂠 tirou</span></div>
      ${ranking.map((pid, i) => {
        const p = s.players[pid];
        return `<div class="rank-row"><span>${medal[i] || ''} ${avatar(pid, 'avatar xs')} ${esc(p.name)}</span><b>${p.taken || 0}</b><span>${p.given || 0}</span><span>${p.drawn || 0}</span></div>`;
      }).join('')}
    </section>
    <div class="bottom-bar">
      ${isHost ? '<button class="btn primary block" data-act="lobby">Nova rodada</button><button class="btn ghost block" data-act="close-room">🗑️ Fechar sala e apagar fotos</button>' : `<div class="waiting">Aguardando ${esc(pname(s.hostId))} começar outra rodada…</div>`}
      <button class="btn ghost block" data-act="leave">Sair da sala</button>
    </div>
  </div>`;
}

// ---------- Modais ----------
function openSheet(kind, html, dismissable = true) {
  const sheet = modalRoot.querySelector('.sheet');
  if (modalKind === kind && sheet) {
    sheet.innerHTML = html; // atualiza sem repetir a animação de abrir
    return;
  }
  modalKind = kind;
  modalRoot.innerHTML = `<div class="backdrop" ${dismissable ? 'data-act="close"' : ''}></div><div class="sheet">${html}</div>`;
}
function closeModal() {
  modalRoot.innerHTML = '';
  modalKind = null;
  distributeCtx = null;
  ruleCtx = null;
}

function openMenu() {
  const s = state;
  const isHost = s.hostId === me;
  const tp = s.current?.pending ? s.current.by : turnPid(s);
  openSheet('menu', `
    <h2>Menu</h2>
    <div class="menu">
      <button data-act="show-rules">📜 Ver regras</button>
      <button data-act="show-log">🕑 Histórico</button>
      <button data-act="share">🔗 Convidar pessoas</button>
      <button data-act="avatar-menu">📷 Meu avatar / selfie</button>
      ${
        isHost
          ? `<div class="menu-sep">Host</div>
             <button data-act="skip">⏭️ Pular a vez de ${esc(pname(tp))}</button>
             <button data-act="players">👥 Gerenciar jogadores</button>
             <button data-act="end" class="danger">🏁 Encerrar a brincadeira</button>
             <button data-act="close-room" class="danger">🗑️ Fechar a sala (apaga tudo)</button>`
          : ''
      }
      <div class="menu-sep"></div>
      <button data-act="leave">🚪 Sair da sala</button>
    </div>
    <button class="btn ghost block" data-act="close">Fechar</button>`);
}

function openRules() {
  openSheet('rules', `<h2>Regras <span class="muted">· ${deckLabel(state.settings.deckSize)}</span></h2>
    <div class="scroll">${RANKS.map((r) => {
      const rule = state.settings.rules[r];
      return `<div class="rule-row">${rankBadge(r)}<div class="rule-row-main"><b>${esc(rule.title)}</b>${rule.desc ? `<div class="muted small">${esc(rule.desc)}</div>` : ''}
        <div class="tags">${rule.type === 'distribute' ? `<span class="tag">🥃 distribui ${rule.shots}</span>` : ''}${rule.keep ? '<span class="tag gold">🃏 fica na mão</span>' : ''}${rule.ruleCard ? '<span class="tag">📌 carta regra</span>' : ''}</div></div></div>`;
    }).join('')}</div>
    <button class="btn ghost block" data-act="close">Fechar</button>`);
}

function openLog() {
  const items = [...state.log].reverse();
  openSheet('log', `<h2>Histórico</h2>
    <div class="scroll log">${items.length ? items.map((e) => `<div class="log-row ${e.kind}">${esc(e.text)}</div>`).join('') : '<p class="muted">Nada ainda.</p>'}</div>
    <button class="btn ghost block" data-act="close">Fechar</button>`);
}

function openPlayers() {
  const s = state;
  openSheet('players', `<h2>Jogadores</h2>
    <div class="scroll">${s.order.map((pid) => {
      const p = s.players[pid];
      return `<div class="player-row">${avatar(pid)}<div class="grow">${esc(p.name)}${pid === s.hostId ? ' 👑' : ''}${p.online === false ? ' <span class="tag">offline</span>' : ''}</div>
        ${pid !== me ? `<button class="btn small ghost" data-act="make-host" data-p="${pid}">👑</button><button class="btn small danger" data-act="kick" data-p="${pid}">Remover</button>` : ''}</div>`;
    }).join('')}</div>
    <button class="btn ghost block" data-act="close">Fechar</button>`);
}

function openHandCard(cuid) {
  const c = state.hands[me]?.[cuid];
  if (!c) return;
  const rule = state.settings.rules[c.rank];
  openSheet('handcard', `
    <div class="center">${cardHTML(c, 'lg')}</div>
    <h2 class="center">${esc(rule.title)}</h2>
    ${rule.desc ? `<p class="center muted">${esc(rule.desc)}</p>` : ''}
    <button class="btn primary block" data-act="use-card" data-id="${cuid}">${rule.type === 'distribute' ? `Usar: distribuir ${shotsTxt(rule.shots)}` : 'Usar e descartar'}</button>
    <button class="btn ghost block" data-act="close">Guardar</button>`);
}

function openRuleInput(rank, fromHandUid) {
  const rule = state.settings.rules[rank];
  const rounds = Math.max(1, rule.rounds | 0 || 1);
  ruleCtx = { rank, fromHand: fromHandUid };
  openSheet(
    'rule-input',
    `<h2>📌 Crie sua regra</h2>
    <p class="muted">Ela aparece na tela de todos e vale até ${rounds > 1 ? `completar ${rounds} voltas e chegar` : 'chegar de novo'} a sua vez.</p>
    <textarea id="rule-text" rows="3" maxlength="140" placeholder="Ex.: proibido falar o nome de alguém. Quem falar bebe!"></textarea>
    <button class="btn primary block" data-act="rule-ok">Ativar regra</button>
    ${fromHandUid ? '<button class="btn ghost block" data-act="close">Cancelar</button>' : ''}`,
    !!fromHandUid
  );
  setTimeout(() => document.getElementById('rule-text')?.focus(), 300);
}

function openDistribute(rank, fromHandUid) {
  const rule = state.settings.rules[rank];
  distributeCtx = { rank, fromHand: fromHandUid, total: Math.max(1, rule.shots | 0), alloc: {} };
  renderDistribute();
}

function renderDistribute() {
  const c = distributeCtx;
  const used = Object.values(c.alloc).reduce((a, b) => a + b, 0);
  const left = c.total - used;
  const rule = state.settings.rules[c.rank];
  openSheet(
    'distribute',
    `<h2>🥃 Distribua ${shotsTxt(c.total)}</h2>
    <p class="muted">${esc(rule.title)} · ${left ? `faltam <b>${left}</b>` : 'tudo certo!'}</p>
    <div class="scroll dist-list">${state.order.map((pid) => {
      const p = state.players[pid];
      const n = c.alloc[pid] || 0;
      return `<div class="dist-row ${n ? 'on' : ''}">
        <button class="dist-name" data-act="dist-plus" data-p="${pid}" ${left ? '' : 'disabled'}>${avatar(pid, 'avatar xs')} ${esc(p.name)}${pid === me ? ' <span class="muted">(você)</span>' : ''}</button>
        <div class="stepper">
          <button data-act="dist-minus" data-p="${pid}" ${n ? '' : 'disabled'} aria-label="menos">−</button>
          <b>${n}</b>
          <button data-act="dist-plus" data-p="${pid}" ${left ? '' : 'disabled'} aria-label="mais">+</button>
        </div></div>`;
    }).join('')}</div>
    <button class="btn primary block" data-act="dist-ok" ${left ? 'disabled' : ''}>Mandar beber! 🍻</button>
    ${c.fromHand ? '<button class="btn ghost block" data-act="close">Cancelar</button>' : ''}`,
    !!c.fromHand
  );
}

function ruleEditor(r, rule) {
  return `<details class="rule-edit" data-r="${r}">
    <summary>${rankBadge(r)}<span class="grow">${esc(rule.title)}</span>
      <span class="tags">${rule.type === 'distribute' ? `<span class="tag">🥃${rule.shots}</span>` : ''}${rule.keep ? '<span class="tag gold">🃏</span>' : ''}${rule.ruleCard ? '<span class="tag">📌</span>' : ''}</span></summary>
    <div class="rule-fields">
      <label>Nome da regra</label>
      <input data-f="title" maxlength="60" value="${esc(rule.title)}" />
      <label>Explicação</label>
      <textarea data-f="desc" rows="2" maxlength="240">${esc(rule.desc)}</textarea>
      <label>Ao tirar (ou usar) a carta</label>
      <select data-f="type">
        <option value="text" ${rule.type === 'text' ? 'selected' : ''}>Só mostrar a regra</option>
        <option value="distribute" ${rule.type === 'distribute' ? 'selected' : ''}>Quem tirou distribui shots</option>
      </select>
      <div class="shots-field" ${rule.type === 'distribute' ? '' : 'hidden'}>
        <label>Quantos shots</label>
        <input data-f="shots" type="number" min="1" max="20" inputmode="numeric" value="${rule.shots || 1}" />
      </div>
      <label class="check"><input data-f="keep" type="checkbox" ${rule.keep ? 'checked' : ''} />
        <span><b>Fica na mão de quem tirou</b><br><span class="muted small">A pessoa guarda a carta e descarta quando quiser usar (ex.: ida ao banheiro).</span></span></label>
      <label class="check"><input data-f="ruleCard" type="checkbox" ${rule.ruleCard ? 'checked' : ''} />
        <span><b>Carta regra</b><br><span class="muted small">Quem tirou escreve uma regra. Ela fica ativa na tela de todos até chegar de novo a vez de quem criou.</span></span></label>
      <div class="rounds-field" ${rule.ruleCard ? '' : 'hidden'}>
        <label>Quantas voltas a regra dura</label>
        <input data-f="rounds" type="number" min="1" max="10" inputmode="numeric" value="${rule.rounds || 1}" />
      </div>
    </div>
  </details>`;
}

function openConfig(rules = state.settings.rules, deckSize = state.settings.deckSize) {
  const preset = DECK_PRESETS.includes(deckSize);
  openSheet('config', `
    <h2>Configurar jogo</h2>
    <div class="scroll">
      <label>Quantidade de cartas</label>
      <div class="chips">${DECK_PRESETS.map((n) => `<button class="chip ${preset && deckSize === n ? 'on' : ''}" data-act="deck-size" data-n="${n}">${n || '∞ Ilimitado'}</button>`).join('')}</div>
      <input id="deck-custom" type="number" min="1" max="999" inputmode="numeric" placeholder="Outro número de cartas" value="${preset ? '' : deckSize}" />
      <label class="mt">Regras de cada carta <span class="muted">(toque para editar)</span></label>
      ${RANKS.map((r) => ruleEditor(r, rules[r])).join('')}
    </div>
    <div class="row">
      <button class="btn ghost" data-act="config-reset">Restaurar padrão</button>
      <button class="btn primary grow" data-act="config-save">Salvar</button>
    </div>`, false);
}

function readConfig() {
  const custom = parseInt(document.getElementById('deck-custom').value, 10);
  const chip = modalRoot.querySelector('.chip.on');
  const deckSize = custom > 0 ? Math.min(custom, 999) : chip ? Number(chip.dataset.n) : 52;
  const rules = {};
  modalRoot.querySelectorAll('.rule-edit').forEach((el) => {
    const r = el.dataset.r;
    const f = (k) => el.querySelector(`[data-f="${k}"]`);
    rules[r] = {
      title: f('title').value.trim().slice(0, 60) || DEFAULT_RULES[r].title,
      desc: f('desc').value.trim().slice(0, 240),
      type: f('type').value === 'distribute' ? 'distribute' : 'text',
      shots: Math.min(20, Math.max(1, parseInt(f('shots').value, 10) || 1)),
      keep: f('keep').checked,
      ruleCard: f('ruleCard').checked,
      rounds: Math.min(10, Math.max(1, parseInt(f('rounds').value, 10) || 1)),
    };
  });
  return { deckSize, rules };
}

// ---------- Eventos ----------
const handlers = {
  async create() {
    const name = document.getElementById('name').value.trim();
    if (!name) return toast('Digite seu nome 🙂');
    localStorage.setItem('sueca_name', name);
    await createRoom(name);
  },
  async join() {
    const name = document.getElementById('name').value.trim();
    const c = document.getElementById('code').value.trim().toUpperCase();
    if (!name) return toast('Digite seu nome 🙂');
    if (c.length !== 4) return toast('O código tem 4 letras');
    localStorage.setItem('sueca_name', name);
    await joinRoom(c, name);
  },
  async rejoin(d) {
    const room = normalize(await store.get(d.code));
    if (room && room.players[me]) return enterRoom(d.code);
    localStorage.removeItem('sueca_last');
    renderHome(room ? d.code : '', room ? '' : 'Essa sala não existe mais.');
  },
  'home-reset'() {
    history.replaceState(null, '', location.pathname);
    renderHome();
  },
  share,
  emoji() {
    cyclEmoji();
    if (modalKind === 'avatar') setTimeout(openAvatarMenu, 400);
  },
  'avatar-menu': () => openAvatarMenu(),
  async selfie() {
    const c = code;
    const d = await pickSelfie();
    if (!d || code !== c) return;
    try {
      await store.setPhoto(c, me, d);
      toast('📷 Foto atualizada');
    } catch {
      toast('Não deu para enviar a foto.');
    }
    if (modalKind === 'avatar') openAvatarMenu();
  },
  async 'selfie-remove'() {
    await store.setPhoto(code, me, null).catch(() => {});
    closeModal();
    toast('Foto removida');
  },
  async 'home-selfie'() {
    const d = await pickSelfie();
    if (d) pendingPhoto = d;
    document.querySelector('.selfie-row').outerHTML = selfieRowHTML();
  },
  'home-selfie-clear'() {
    pendingPhoto = null;
    document.querySelector('.selfie-row').outerHTML = selfieRowHTML();
  },
  'close-room'() {
    if (confirm('Fechar a sala para todo mundo? A sala e todas as fotos serão apagadas.')) {
      closeModal();
      closeRoom();
    }
  },
  start: startGame,
  draw: drawCard,
  config: () => openConfig(),
  menu: openMenu,
  close: closeModal,
  'show-rules': openRules,
  'show-log': openLog,
  players: openPlayers,
  skip() {
    closeModal();
    skipTurn();
  },
  end() {
    if (confirm('Encerrar a brincadeira para todo mundo?')) {
      closeModal();
      endGame();
    }
  },
  lobby: backToLobby,
  leave() {
    if (confirm('Sair da sala?')) leaveRoom();
  },
  kick(d) {
    if (confirm(`Remover ${pname(d.p)} da sala?`)) {
      kick(d.p);
      closeModal();
    }
  },
  'make-host'(d) {
    if (confirm(`Passar o comando (host) para ${pname(d.p)}?`)) {
      makeHost(d.p);
      closeModal();
    }
  },
  handcard: (d) => openHandCard(d.id),
  'use-card': (d) => useCard(d.id),
  'dist-plus'(d) {
    distributeCtx.alloc[d.p] = (distributeCtx.alloc[d.p] || 0) + 1;
    renderDistribute();
  },
  'dist-minus'(d) {
    distributeCtx.alloc[d.p] = Math.max(0, (distributeCtx.alloc[d.p] || 0) - 1);
    renderDistribute();
  },
  async 'dist-ok'() {
    const { alloc, fromHand } = distributeCtx;
    closeModal();
    const ok = await distribute(alloc, fromHand);
    if (!ok) toast('Não deu para distribuir (a vez pode ter sido pulada).');
  },
  'deck-size'(d, el) {
    modalRoot.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === el));
    document.getElementById('deck-custom').value = '';
  },
  'config-reset'() {
    const { deckSize } = readConfig();
    openConfig(clone(DEFAULT_RULES), deckSize);
  },
  async 'rule-ok'() {
    const text = document.getElementById('rule-text').value.trim().slice(0, 140);
    if (!text) return toast('Escreva a regra 🙂');
    const { fromHand } = ruleCtx;
    closeModal();
    const ok = await createRule(text, fromHand);
    if (!ok) toast('Não deu para criar a regra (a vez pode ter sido pulada).');
  },
  'end-rule'(d) {
    if (confirm('Encerrar esta regra agora?')) endRule(d.id);
  },
  'config-save'() {
    saveSettings(readConfig());
    closeModal();
    toast('✅ Regras salvas');
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = handlers[el.dataset.act];
  if (fn) {
    e.preventDefault();
    fn(el.dataset, el);
  }
});

modalRoot.addEventListener('change', (e) => {
  if (e.target.matches('select[data-f="type"]')) {
    e.target.closest('.rule-fields').querySelector('.shots-field').hidden = e.target.value !== 'distribute';
  }
  if (e.target.matches('input[data-f="ruleCard"]')) {
    e.target.closest('.rule-fields').querySelector('.rounds-field').hidden = !e.target.checked;
  }
  if (e.target.id === 'deck-custom' && e.target.value) modalRoot.querySelectorAll('.chip').forEach((c) => c.classList.remove('on'));
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.target.id === 'code' || e.target.id === 'name') && !code) {
    (document.querySelector('[data-act="join"]') && document.getElementById('code')?.value ? handlers.join : handlers.create)();
  }
});
