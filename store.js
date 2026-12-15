// Camada de sincronização da sala.
// - Com firebase-config.js preenchido: usa Firebase Realtime Database (multijogador real).
// - Sem configuração: modo local, sincroniza abas do mesmo navegador (bom para testar).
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
  const roomRef = (code) => db.ref(database, 'rooms/' + code);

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
      const onlineRef = db.ref(database, `rooms/${code}/players/${pid}/online`);
      const off = db.onValue(db.ref(database, '.info/connected'), (snap) => {
        if (snap.val() === true) {
          db.onDisconnect(onlineRef).set(false);
          db.set(onlineRef, true);
        }
      });
      return () => {
        off();
        db.onDisconnect(onlineRef).cancel();
      };
    },
  };
}

function createLocalStore() {
  const channel = new BroadcastChannel('sueca-local');
  const listeners = new Map();
  const key = (c) => 'sueca_room_' + c;
  const read = (c) => JSON.parse(localStorage.getItem(key(c)) || 'null');
  const emit = (c) => {
    const v = read(c);
    (listeners.get(c) || new Set()).forEach((cb) => cb(v));
  };
  const write = (c, v) => {
    if (v === null) localStorage.removeItem(key(c));
    else localStorage.setItem(key(c), JSON.stringify(v));
    setTimeout(() => emit(c));
    channel.postMessage(c);
  };
  channel.onmessage = (e) => emit(e.data);

  return {
    mode: 'local',
    subscribe(code, cb) {
      if (!listeners.has(code)) listeners.set(code, new Set());
      listeners.get(code).add(cb);
      setTimeout(() => cb(read(code)));
      return () => listeners.get(code).delete(cb);
    },
    async get(code) {
      return read(code);
    },
    async create(code, data) {
      if (read(code)) return false;
      write(code, clean(data));
      return true;
    },
    async transact(code, fn) {
      const cur = read(code);
      if (cur === null) return false;
      const out = fn(cur);
      if (out === undefined) return false;
      write(code, clean(out));
      return true;
    },
    presence() {
      return () => {};
    },
  };
}
