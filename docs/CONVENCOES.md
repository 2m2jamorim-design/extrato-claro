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
