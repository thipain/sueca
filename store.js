// Camada de sincronização da sala.
// - Com firebase-config.js preenchido: usa Firebase Realtime Database (multijogador real).
// - Sem configuração: modo local, sincroniza abas do mesmo navegador (bom para testar).
//
// Dados no banco:
//   rooms/{código}          estado da sala (jogadores, regras, baralho...)
//   photos/{código}/{id}    selfies dos jogadores, fora da sala para não reenviar a cada jogada
//   roomIndex/{código}      horário da última atividade, para apagar salas abandonadas
import { firebaseConfig } from './firebase-config.js';

export async function createStore() {
  if (firebaseConfig && firebaseConfig.databaseURL) return createFirebaseStore(firebaseConfig);
  return createLocalStore();
}

const clean = (v) => (v === null ? null : JSON.parse(JSON.stringify(v))); // remove undefined (Firebase não aceita)

async function createFirebaseStore(cfg) {
  const V = '10.12.2';
  const { initializeApp } = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`);
  const db = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-database.js`);
  const database = db.getDatabase(initializeApp(cfg));
  const r = (path) => db.ref(database, path);
  const roomRef = (code) => r('rooms/' + code);

  return {
    mode: 'firebase',
    subscribe(code, cb) {
      return db.onValue(roomRef(code), (snap) => cb(snap.val()));
    },
    async get(code) {
      return (await db.get(roomRef(code))).val();
    },
    // Cria a sala só se o código ainda não existir.
    async create(code, data) {
      const res = await db.runTransaction(roomRef(code), (cur) => (cur === null ? clean(data) : undefined));
      return res.committed;
    },
    // fn recebe o estado atual e devolve o novo (undefined = cancelar, null = apagar a sala).
    async transact(code, fn) {
      const res = await db.runTransaction(roomRef(code), (cur) => {
        // null pode ser só cache vazio: devolver null faz o Firebase tentar de novo com o valor real.
        if (cur === null) return null;
        const out = fn(cur);
        return out === undefined ? undefined : clean(out);
      });
      return res.committed;
    },
    presence(code, pid) {
      const onlineRef = r(`rooms/${code}/players/${pid}/online`);
      const off = db.onValue(r('.info/connected'), (snap) => {
        if (snap.val() === true) {
          db.onDisconnect(onlineRef).set(false);
          db.set(onlineRef, true).catch(() => {});
        }
      });
      return () => {
        off();
        db.onDisconnect(onlineRef).cancel();
      };
    },

    // Fotos
    subscribePhotos(code, cb) {
      return db.onValue(r('photos/' + code), (snap) => cb(snap.val() || {}));
    },
    setPhoto(code, pid, dataUrl) {
      return dataUrl ? db.set(r(`photos/${code}/${pid}`), dataUrl) : db.remove(r(`photos/${code}/${pid}`));
    },
    removePhotos(code) {
      return db.remove(r('photos/' + code));
    },

    // Índice de atividade e limpeza
    touch(code, t = Date.now()) {
      return db.set(r('roomIndex/' + code), t);
    },
    removeIndex(code) {
      return db.remove(r('roomIndex/' + code));
    },
    async staleRooms(cutoff) {
      const q = db.query(r('roomIndex'), db.orderByValue(), db.endAt(cutoff), db.limitToFirst(20));
      return Object.keys((await db.get(q)).val() || {});
    },
  };
}

function createLocalStore() {
  const channel = new BroadcastChannel('sueca-local');
  const listeners = new Map(); // chave -> Set(cb)
  const load = (k, empty = null) => JSON.parse(localStorage.getItem(k) || 'null') ?? empty;
  const roomKey = (c) => 'sueca_room_' + c;
  const photoKey = (c) => 'sueca_photos_' + c;
  const emit = (k) => (listeners.get(k) || new Set()).forEach((cb) => cb(k.startsWith('sueca_photos_') ? load(k, {}) : load(k)));
  const save = (k, v) => {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, JSON.stringify(v));
    setTimeout(() => emit(k));
    channel.postMessage(k);
  };
  const listen = (k, cb, empty) => {
    if (!listeners.has(k)) listeners.set(k, new Set());
    listeners.get(k).add(cb);
    setTimeout(() => cb(load(k, empty)));
    return () => listeners.get(k).delete(cb);
  };
  channel.onmessage = (e) => emit(e.data);

  return {
    mode: 'local',
    subscribe: (code, cb) => listen(roomKey(code), cb, null),
    async get(code) {
      return load(roomKey(code));
    },
    async create(code, data) {
      if (load(roomKey(code))) return false;
      save(roomKey(code), clean(data));
      return true;
    },
    async transact(code, fn) {
      const cur = load(roomKey(code));
      if (cur === null) return true; // sala já não existe
      const out = fn(cur);
      if (out === undefined) return false;
      save(roomKey(code), clean(out));
      return true;
    },
    presence() {
      return () => {};
    },

    subscribePhotos: (code, cb) => listen(photoKey(code), cb, {}),
    async setPhoto(code, pid, dataUrl) {
      const all = load(photoKey(code), {});
      if (dataUrl) all[pid] = dataUrl;
      else delete all[pid];
      save(photoKey(code), all);
    },
    async removePhotos(code) {
      save(photoKey(code), null);
    },

    async touch(code, t = Date.now()) {
      const idx = load('sueca_index', {});
      idx[code] = t;
      localStorage.setItem('sueca_index', JSON.stringify(idx));
    },
    async removeIndex(code) {
      const idx = load('sueca_index', {});
      delete idx[code];
      localStorage.setItem('sueca_index', JSON.stringify(idx));
    },
    async staleRooms(cutoff) {
      return Object.entries(load('sueca_index', {})).filter(([, t]) => t <= cutoff).map(([c]) => c);
    },
  };
}
