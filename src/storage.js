// Guarda o estado do cofre NESTE aparelho (IndexedDB). O que fica aqui já está cifrado (ver vault.js).
// A chave do navegador (não extraível) e o pedido pendente também ficam aqui. Nada disso sai do aparelho.
// Sem IndexedDB (ex.: alguns modos privados), usa memória: funciona, mas some ao fechar a aba.
const NOME = "saldo-explicado-cofre", LOJA = "kv";
const memoria = new Map();
const sujo = new Set(); // chaves cuja versão mais nova só existe em memória (a gravação no IndexedDB falhou ou não existe)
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
  if (sujo.has(chave)) return memoria.get(chave); // a memória é mais nova que o disco: nunca devolver o dado velho
  const db = await abrir();
  if (!db) return memoria.get(chave);
  try { return await pedir(db.transaction(LOJA).objectStore(LOJA).get(chave)); } catch { return memoria.get(chave); }
}
/** Grava e só devolve true quando o navegador CONFIRMOU a transação inteira. false = ficou só em memória (some ao fechar a aba). */
export async function gravar(chave, valor) {
  const db = await abrir();
  const emMemoria = () => { memoria.set(chave, valor); sujo.add(chave); return false; };
  if (!db) return emMemoria();
  try {
    await new Promise((ok, erro) => {
      const tx = db.transaction(LOJA, "readwrite");
      tx.oncomplete = () => ok();
      tx.onerror = () => erro(tx.error);
      tx.onabort = () => erro(tx.error || new Error("transação cancelada"));
      tx.objectStore(LOJA).put(valor, chave);
    });
    sujo.delete(chave); memoria.delete(chave);
    return true;
  } catch { return emMemoria(); }
}
/** Há algo que só existe em memória (e portanto se perde ao fechar a aba)? */
export const temPendenteEmMemoria = () => sujo.size > 0;

/**
 * Executa fn sem que outra aba/janela do mesmo navegador rode outra função protegida ao mesmo tempo.
 * Com a Web Locks API a trava vale entre abas; sem ela, vale só dentro desta aba (melhor esforço).
 * Use para o ciclo ler -> reconciliar -> gravar, que não pode ser interrompido por outra gravação.
 */
let fila = Promise.resolve();
export function comTrava(fn) {
  if (typeof navigator !== "undefined" && navigator.locks?.request) return navigator.locks.request(NOME, () => fn());
  const p = fila.then(() => fn(), () => fn());
  fila = p.catch(() => {});
  return p;
}
/** Só para testes: troca o banco por um falso (ou null para simular um navegador sem IndexedDB). */
export function _definirBancoParaTeste(db) { dbPromessa = Promise.resolve(db); memoria.clear(); sujo.clear(); }
export async function apagar(chave) {
  memoria.delete(chave); sujo.delete(chave);
  const db = await abrir();
  if (db) { try { await pedir(db.transaction(LOJA, "readwrite").objectStore(LOJA).delete(chave)); } catch { /* segue */ } }
}
export async function apagarTudo() {
  memoria.clear(); sujo.clear();
  const db = await abrir();
  if (db) { try { await pedir(db.transaction(LOJA, "readwrite").objectStore(LOJA).clear()); } catch { /* segue */ } }
}
