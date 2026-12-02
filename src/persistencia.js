// Gravação do cofre neste aparelho: junta o cofre (vault.js) com o armazenamento (storage.js).
// Duas regras: (1) ler -> reconciliar -> gravar acontece numa trava só, para duas abas não se atropelarem;
// (2) só se diz "salvo" quando o navegador confirmou. Se não confirmou, S.somenteMemoria avisa a tela.
import * as V from "./vault.js";
import * as St from "./storage.js";

/**
 * Grava o estado atual (já cifrado) sem alterar o conteúdo. Devolve true se ficou no armazenamento do navegador.
 * Proteção contra aba velha: dentro da trava, relê o que está guardado. Se lá há uma revisão MAIS NOVA do mesmo cofre
 * (outra aba salvou enquanto esta estava parada), esta gravação não pode apagá-la:
 *  - modo "seguranca" (abrir o cofre, contar senhas erradas): guarda só o contador de segurança em cima da versão nova;
 *  - modo "substituir" (restaurar backup, recuperar, criar): é uma troca de propósito e vale;
 *  - padrão (ações que mudam o cofre): recusa com estado_obsoleto, sem sobrescrever nada.
 */
export async function gravarEstado(S, { modo = "padrao" } = {}) {
  return St.comTrava(async () => {
    const guardado = await St.ler("estado");
    const velho = modo !== "substituir" && guardado && S.estado && guardado.vaultId === S.estado.vaultId
      && (guardado.dados?.rev || 0) > (S.estado.dados?.rev || 0);
    if (velho) {
      if (modo !== "seguranca") throw new V.ErroCofre("estado_obsoleto", "O cofre foi alterado em outra aba ou janela depois que esta foi aberta. Nada foi sobrescrito. Recarregue a página, abra o cofre de novo e repita a ação.");
      const seg = S.estado.seguranca;
      // se esta aba já abriu o cofre com a versão antiga, traz os dados novos para dentro da sessão (senão o próximo salvar os apagaria)
      S.estado = S.sessao ? await V.reconciliar(S.estado, S.sessao, guardado) : { ...guardado };
      S.estado = { ...S.estado, seguranca: seg };
    }
    const ok = await St.gravar("estado", S.estado);
    S.somenteMemoria = !ok;
    return ok;
  });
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
