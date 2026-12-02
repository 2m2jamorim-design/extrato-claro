// Gravação do cofre neste aparelho: junta o cofre (vault.js) com o armazenamento (storage.js).
// Duas regras: (1) ler -> reconciliar -> gravar acontece numa trava só, para duas abas não se atropelarem;
// (2) só se diz "salvo" quando o navegador confirmou. Se não confirmou, S.somenteMemoria avisa a tela.
import * as V from "./vault.js";
import * as St from "./storage.js";

/** Grava o estado atual (já cifrado) sem alterar o conteúdo. Devolve true se ficou no armazenamento do navegador. */
export async function gravarEstado(S) {
  const ok = await St.comTrava(() => St.gravar("estado", S.estado));
  S.somenteMemoria = !ok;
  return ok;
}

/**
 * Salva os dados da sessão: se outra aba gravou uma revisão mais nova, junta com ela antes; depois cifra e grava.
 * Devolve { persistente }. Se persistente for false, o cofre está só na memória desta aba.
 */
export async function persistir(S) {
  return St.comTrava(async () => {
    S.estado = await V.reconciliar(S.estado, S.sessao, await St.ler("estado"));
    S.estado = await V.salvar(S.estado, S.sessao);
    const ok = await St.gravar("estado", S.estado);
    S.somenteMemoria = !ok;
    return { persistente: ok };
  });
}
