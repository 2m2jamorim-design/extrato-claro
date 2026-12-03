# Convenções de cálculo

Estas convenções existem para que duas pessoas diferentes (ou duas ferramentas) cheguem exatamente ao mesmo número. O motor (`src/engine.js`) e o gabarito independente (`scripts/gerar_dados.py`, que usa frações exatas) seguem as mesmas regras, e os testes comparam os dois.

## Unidades inteiras
- Preço da cota: centavos de dólar. Câmbio: centésimos de real por dólar. Dinheiro: "u" = 1/10.000 de real.
- Centavos de dólar × centésimos de real = 1/10.000 de real, então as multiplicações são exatas. Não há ponto flutuante nas contas.

## Marcação mensal
- O saldo de cada mês é medido na cotação e no câmbio do **fim do mês** (arquivo `cotacoes.csv`). O saldo inicial é o saldo final do mês anterior.
- A linha `abertura` usa a cotação do mês anterior ao primeiro mês do extrato.

## Fluxos
- **Aporte**: entra pelo valor `quantidade × preço × câmbio aplicado`. A tarifa fixa (US$) convertida pelo câmbio aplicado é custo pago do bolso, somado às entradas.
- **Resgate**: sai pelo valor bruto; a tarifa é descontada do que a pessoa recebe (saídas = bruto − tarifa).
- **Taxa** (custódia): custo pago do bolso, somado às entradas. Linhas de taxa têm tarifa zero (para não contar duas vezes).
- Custos totais do mês = custos de aportes + custos de resgates + taxas.

## Decomposição do resultado
Cada lote de cotas (FIFO: primeiro a entrar, primeiro a sair) tem preço base e câmbio base.
- Efeito do ativo = cotas × (preço final − preço base) × câmbio base.
- Efeito do câmbio = cotas × preço final × (câmbio final − câmbio base).
- A soma dos dois é a variação total em reais daquele lote. Para cotas vendidas, "final" é o preço e câmbio do resgate; para cotas mantidas, é a cotação do fim do mês.
- Resultado líquido = efeito do ativo + efeito do câmbio − custos.
- Exemplo do desafio: 100 cotas × US$ 10 × R$ 5 = R$ 5.000 → 100 × US$ 10,50 × R$ 4,80 = R$ 5.040. Ativo +R$ 250, câmbio −R$ 210, total +R$ 40.

## Reconciliação
saldo inicial + entradas − saídas + resultado líquido = saldo final, **exato em u**. Se não fechar, o extrato não é mostrado ("não foi possível calcular").

## Arredondamento na exibição
- Cada valor é arredondado para centavos, meio acima (longe do zero).
- Como cada parcela é arredondada separadamente, a soma exibida pode diferir em poucos centavos. Nesse caso aparece uma linha **"Ajuste de arredondamento"** na reconciliação; nada é escondido.

## Carência
Regra REG-7.2: cotas só podem ser resgatadas 30 dias após a compra. Resgate de cota mais nova é recusado.

## Sem percentual de retorno
Regra REG-RET-1: o extrato mostra valores em reais, nunca "rentabilidade %".

## Análise por período (dia, semana, quinzena, mês, ano)
- **Cotações diárias** (`data/cotacoes_diarias.csv`, fictícias): 366 dias de 31/12/2024 a 31/12/2025. O último dia de cada mês é exatamente a cotação mensal, e o dia 15 é a cotação usada nas compras e vendas da demonstração; entre esses pontos a série é interpolada com uma oscilação fixa e determinística. Por isso **os números mensais não mudaram**. O site confere, ao carregar, que as datas são seguidas e que o fim de cada mês bate com a cotação mensal; se não bater, a análise por período não é mostrada.
- **Períodos**: dia; semana = blocos do mês (1–7, 8–14, 15–21, 22–28, 29–fim); quinzena = 1–15 e 16–fim; mês; ano. Os blocos de semana não são semanas do calendário.
- **Conta**: a mesma do mês. A posição no começo do período é marcada na cotação do **dia anterior** ao primeiro dia; compras entram pelo próprio preço; vendas saem em FIFO; resultado = efeito da cota + efeito do dólar − custos; saldo inicial + entradas − saídas + resultado = saldo final, exato em u (1/10.000 de real). Se a conta não fechar ou faltar cotação, a tela mostra “não foi possível calcular” e nenhum número.
- **Somam entre períodos** (exatos em u): resultado líquido, entradas, saídas, custos e a variação do saldo. **Não somam**: a divisão “da cota” e “do dólar”, porque cada período mede a partir do seu próprio começo (termos cruzados). A tela nunca soma essa divisão entre períodos e avisa a pessoa.
- **Comparação**: só em reais (sem percentual). “Melhor” = maior resultado líquido em reais. A diferença é decomposta em cota + dólar − custos e a soma das partes é exatamente a diferença (conferido nos testes e mostrado na tela). Avisos automáticos: quantidade média de cotas diferente, número de dias diferente, e que dinheiro colocado/retirado não é resultado.
- **Conferências**: `tests/periodos.test.mjs` compara o mês do motor novo com o extrato mensal, os 1.383 períodos com `data/gabarito_periodos.csv` (calculado de forma independente em Python com frações exatas), a soma entre escalas e as identidades da conta. `tests/e2e_analise.py` confere a tela.

## Aparência, bonecos do Início e ajudante do canto
- **Tema e letra**: `data-tema="claro|escuro"` na raiz da página, definido antes de desenhar por `src/tema-inicial.js` (arquivo à parte, porque a CSP não aceita script embutido): usa a escolha guardada ou, se não houver, a do aparelho. O tamanho da letra é a variável CSS `--escala` (0,85 · 1 · 1,15 · 1,3 · 1,5 · 1,75) multiplicada ao tamanho-base. Só se grava algo no aparelho quando a pessoa clica em um dos botões (chaves `saldo_tema` e `saldo_escala`).
- **Início**: três bonecos sempre em movimento leve (`dandoVida`), com dica ao passar o mouse ou ao receber o foco pelo teclado e explicação completa ao clicar (uma de cada vez; Esc fecha).
- **Ajudante do canto** (`src/ajudante.js`): só em Meu extrato e Simule; aparece depois de 60 a 120 s; não aparece com a aba escondida, com a pessoa digitando num campo ou com uma explicação de boneco aberta (tenta de novo em 8 s); some sozinho em 25 s sem resposta (60 s com as opções abertas); “Agora não” volta no ciclo seguinte; “Não aparecer mais” grava uma marca só na aba (`sessionStorage`). Nunca muda o foco ao aparecer.
- **Visual**: cartões com cantos de 16 a 22 px e sombra suave, tabelas com cantos arredondados, filtros em lista (Investidor, Mês).
- Testes: `tests/e2e_aparencia.py` (tema, letra, 320 px com letra 175%, contraste, ajudante com relógio simulado) e `tests/e2e_inicio.py`.

## Linguagem para quem não é do mercado (revisão de 03/12/2026)
- Na tela, usamos "cota" e "dólar" em vez de "ativo" e "câmbio" para dizer de onde veio a variação do saldo (nomes internos do código e das colunas do CSV exportado continuam `efeito_ativo` e `efeito_cambio`).
- Concordância automática: `nCotas(n)` ("1 cota", "2 cotas") e verbos no singular/plural nas frases de contagem ("1 de 12 meses deu ganho").
- Nada de percentual de variação do saldo na tela (REG-RET-1): só reais. O percentual que sobra é o do CUSTO da simulação (custo ÷ valor enviado), que não é retorno.
- Números sempre no padrão brasileiro (vírgula decimal, ponto de milhar), inclusive nas dicas do cofre.
