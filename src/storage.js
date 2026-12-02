// Guarda o estado do cofre NESTE aparelho (IndexedDB). O que fica aqui já está cifrado (ver vault.js).
// A chave do navegador (não extraível) e o pedido pendente também ficam aqui. Nada disso sai do aparelho.
// Sem IndexedDB (ex.: alguns modos privados), usa memória: funciona, mas some ao fechar a aba.
const NOME = "saldo-explicado-cofre", LOJA = "kv";
const memoria = new Map();
let dbPromessa = null;

function abrir() {
  if (dbPromessa) return dbPromessa;
  dbPromessa = new Promise((ok) => {
    try {
      if (typeof indexedDB === "undefined") return ok(null);
      const rq = indexedDB.open(NOME, 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore(LOJA);
      rq.onsuccess = () => ok(rq.result);
      rq.onerror = () => ok(null);
      rq.onblocked = () => ok(null);
    } catch { ok(null); }
  });
  return dbPromessa;
}
const pedir = (rq) => new Promise((ok, erro) => { rq.onsuccess = () => ok(rq.result); rq.onerror = () => erro(rq.error); });

export async function persistente() { return (await abrir()) !== null; }
export async function ler(chave) {
  const db = await abrir();
  if (!db) return memoria.get(chave);
  try { return await pedir(db.transaction(LOJA).objectStore(LOJA).get(chave)); } catch { return memoria.get(chave); }
}
export async function gravar(chave, valor) {
  const db = await abrir();
  if (!db) { memoria.set(chave, valor); return false; }
  try { await pedir(db.transaction(LOJA, "readwrite").objectStore(LOJA).put(valor, chave)); return true; }
  catch { memoria.set(chave, valor); return false; }
}
export async function apagar(chave) {
  memoria.delete(chave);
  const db = await abrir();
  if (db) { try { await pedir(db.transaction(LOJA, "readwrite").objectStore(LOJA).delete(chave)); } catch { /* segue */ } }
}
export async function apagarTudo() {
  memoria.clear();
  const db = await abrir();
  if (db) { try { await pedir(db.transaction(LOJA, "readwrite").objectStore(LOJA).clear()); } catch { /* segue */ } }
}
