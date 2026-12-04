# Saldo Explicado

Projeto **Saldo Explicado · Radar M-GBI** (nome do projeto: Saldo Explicado; time: Radar M-GBI). Demonstração do **Hacklab Glina 2026, Desafio 3 ("Extrato que qualquer um entende")**, com o simulador do Desafio 2 integrado. Todos os dados são **fictícios**.

Um extrato de investimento internacional (cotas em dólar, aportes em reais) que responde, na primeira tela, a cinco perguntas: quanto eu tenho, quanto coloquei, quanto retirei, o que mudou e quanto custou. A conta sempre fecha ao centavo; se não fechar ou faltar dado, o site diz "não foi possível calcular".

## Para quem avalia (resumo do edital, item 9.2)
- **Demo, sem cadastro nem instalação:** https://2m2jamorim-design.github.io/saldo-explicado/
- **Vídeo (1:55, sem som, uma pessoa usando o site) e apresentação:** https://2m2jamorim-design.github.io/saldo-explicado/apresentacao/ · PDF: https://2m2jamorim-design.github.io/saldo-explicado/apresentacao/Saldo-Explicado-apresentacao.pdf · MP4: https://2m2jamorim-design.github.io/saldo-explicado/apresentacao/Saldo-Explicado-video-demonstracao.mp4
- **Como testar em 3 minutos:** (1) *Meu extrato*: escolha o investidor e o mês; leia as cinco respostas e toque num bonequinho “?”. (2) Role até “De onde vem o seu saldo?” e veja um mês negativo explicado. (3) *Simule*: o valor de exemplo (R$ 10.200) dá 197 cotas; troque o dólar para 5,50 e veja 179; abra “Ver como isso aparece no meu extrato”.
- **O que faz:** Desafio 3 (extrato de 12 meses para 3 investidores fictícios: aporta todo mês, só mantém, resgate parcial) com o simulador do Desafio 2 integrado.
- **Tecnologias:** HTML, CSS e JavaScript puros (módulos ES), sem dependências em execução, sem servidor; contas em números inteiros; GitHub Pages; testes em Node (`node:test`) e no Chrome (Playwright).
- **Dados fictícios:** tudo em `data/`, gerado por script próprio (`scripts/`); nenhum dado real de pessoa ou empresa.
- **Componentes de terceiros:** nenhum no site. Ferramentas só de desenvolvimento e teste (Node.js, Python, Playwright, Chrome) não são distribuídas. Sem componentes copyleft.

### Mapa dos requisitos
| Pedido no desafio | Onde está |
|---|---|
| Responder logo quanto tenho, o que mudou e por quê | Meu extrato: cinco respostas na primeira tela |
| Patrimônio em reais e em dólar; variação do mês | Cartão “Quanto eu tenho?” (cotas × US$ × câmbio) |
| Separar cota, câmbio, aportes, resgates e taxas | Cartões, “De onde vem o seu saldo?”, tabela “Mesmos números, em ordem” |
| Cada número ligado à linha de origem | “Linhas de origem” em cada frase; ids de `movimentos.csv` e `cotacoes.csv` |
| Soma das partes = resultado do mês | “A conta fecha” em todos os 36 meses; linha de ajuste quando há arredondamento |
| Dado insuficiente → “não foi possível calcular” | Motor recusa e explica; nunca inventa valor |
| Gráfico com tabela equivalente | Tabela abaixo de cada gráfico, legível em 320 px |
| Convenção ativo × câmbio explícita | `docs/CONVENCOES.md` |
| Gabarito independente | `data/gabarito_mensal.csv` e `data/gabarito_periodos.csv` (Python, separado do motor) |
| D2: cenários A (197 cotas) e B (179 cotas) lado a lado | Simule |
| D2: custo total sem esconder o spread, sobra visível, recibo, ponte para o extrato | Simule: custo total, caminho do dinheiro, “Para onde foi cada real” |
| D2: documentos fictícios e checklist separados dos custos | Simule: “Documentos (exemplo fictício)” |
| D2: parâmetros e memória de cálculo publicados; link do recibo; alerta de custo; resgate | Simule (níveis Médio e Difícil) |

### Testes realizados
84 testes automáticos (`npm test`), conferidos contra gabarito independente; bateria de 50 (`npm run bateria`); 138 pessoas simuladas no Chrome (`npm run pessoas30`) e outras suítes de navegador (`tests/e2e_*.py`), todas rodando na integração contínua a cada mudança. As pessoas simuladas são roteiros automáticos que imitam o uso, não pessoas de verdade.

**Retorno de pessoas reais** (pessoas que o autor convidou para olhar o site durante o desenvolvimento; conversas informais, relatadas pelo autor, sem roteiro formal nem contagem registrada):
| O que disseram | O que mudou |
|---|---|
| Gostaram dos bonequinhos. | Mantidos; ganharam o botão Ajuda fixo no canto e um bonequinho em cada campo do Simule. |
| Nas primeiras versões a cota era difícil de entender; com a explicação ficou melhor. | Caixa “O que é uma cota?”, glossário e bonequinho da dúvida. |
| Na primeira versão o layout no celular era ruim; depois do ajuste, “ficou muito melhor”. | Menu e filtros compactos; saldo visível na primeira tela do celular. |
| Perguntaram se dá para investir pelo site. | Nova pergunta no Início: “Posso investir por aqui?” (não; é demonstração). |
| Perguntaram quem atualiza o extrato, se é a empresa responsável. | Nova pergunta no Início: “Quem atualiza o meu extrato?” |
| Uma pessoa achou “massa, dá pra ganhar dinheiro”. | Sinal de que o site podia parecer promessa de ganho: nova pergunta “Dá para ganhar dinheiro com isso?”, que diz que o site não promete ganho e aponta um mês negativo. |

### Limitações
Dados e regras inventados; não é recomendação de investimento e não mostra % de retorno de propósito. Sem servidor: o cofre não tem revogação à distância, e perder a senha e o código de recuperação perde os dados. Sem auditoria independente. Não testado com leitor de tela real nem em todos os celulares. Cotações diárias são fictícias. Não há “Pergunte ao extrato” com pergunta livre nem painel do assessor (itens opcionais do nível Difícil).

## Como rodar
Sem instalação de dependências. Precisa de Node 20+ (testes) e de qualquer servidor de arquivos.

```bash
npm run serve          # abre em http://localhost:8000
npm test               # 83 testes (motor, simulador, períodos, cofre, auditoria) + confere se a API gerada está em dia
npm run dados          # (opcional) regenera os CSVs fictícios e o gabarito (Python 3)
npm run api            # regenera /api/v1 a partir de data/
```

## Como está organizado
| Pasta | Conteúdo |
|---|---|
| `data/` | Fonte da verdade: `movimentos.csv`, `cotacoes.csv`, `gabarito_mensal.csv` e `gabarito_periodos.csv` (cálculo independente), `cotacoes_diarias.csv` (cotações diárias fictícias), regras, glossário, dicionário de colunas |
| `src/engine.js` | Motor de cálculo (funções puras, números inteiros) |
| `src/app.js` | Interface (sem `innerHTML`; texto sempre via `textContent`) |
| `src/vault.js`, `src/cofre.js`, `src/storage.js` | Cofre local cifrado, autorização de aparelhos, telas e armazenamento no aparelho |
| `tests/` | `*.test.mjs`: gabarito, desafio, simulador, rastreabilidade, validação de dados, cofre. Navegador (Playwright, com `npm run serve` ligado): `e2e_cofre.py` (2 aparelhos, sem envio de dados), `e2e_leigo.py` (erros de digitação, teclado, celular, escuro, contraste, iframe, 2 abas), `ui_check.py` |
| `api/` | API de leitura em JSON estático (gerada por `scripts/build-api.mjs`) |
| `src/i18n.js`, `i18n/` | Idioma: o tradutor troca cada texto da tela por um dicionário de frases-modelo (números ficam iguais). `python3 scripts/build-i18n.py` monta `src/i18n-en.js`; `tests/e2e_ingles.py` percorre todos os estados em inglês e falha se sobrar português |
| `docs/CONVENCOES.md` | Como cada número é calculado |
| `docs/SEGURANCA.md` | Modelo de ameaças do cofre, limites e perguntas para quem compra |

## Dados abertos e IAs
Tudo está em `/api/index.json` (somente leitura, sem chave). Guia para assistentes de IA em `llms.txt`. Contribuições (de pessoas ou IAs) entram por issue ou pull request, com a ferramenta declarada, e são revisadas antes de qualquer mudança nos dados. Veja `CONTRIBUTING.md`.

## Telas visíveis
O menu tem três botões lado a lado: **Saldo Explicado** (o Início: começa em “Tire suas dúvidas”, com os três bonecos e as perguntas clicáveis), **Meu extrato** (com o filtro **Investidor** ao lado do filtro de mês) e **Simule**. A página **Por que confiar?** abre por um botão no fim do Início. No topo de todas as telas há o idioma **BR | US** (português ou inglês; em inglês os valores continuam no formato brasileiro, R$ 1.234,56), o **dia/noite** em pílula com sol e lua (no mesmo formato do site oficial do Hacklab) e **A− / A+** (tamanho da letra); dia/noite e letra ficam só neste aparelho (`localStorage`); o idioma vale só na aba aberta (`sessionStorage`) — o site sempre abre em português (BR). No Meu extrato e no Simule há um botão **Ajuda** (com o bonequinho) sempre no canto da tela, inclusive no celular; a primeira pergunta “precisa de ajuda?” vem uns 12 segundos depois de a pessoa chegar e as seguintes a cada 1 a 2 minutos (`src/ajudante.js`; não rouba o foco, espera enquanto a pessoa digita, a pergunta some sozinha, “Não perguntar mais” vale até fechar a aba e desliga só a pergunta). No Simule, cada campo (valor enviado, câmbio de referência, taxa de entrada, margem do câmbio, tarifa fixa, preço da cota) tem o bonequinho da dúvida ao lado, que explica o que o campo significa. As telas **Meu cofre**, **Privacidade** e **API** continuam no código, mas ficam fora da vista: para a pessoa que usa, esses endereços levam ao Início. Quem desenvolve ou testa as abre com `?extras=1` (por exemplo `#/cofre?extras=1`; vale até fechar a aba). **Bonequinhos** (desenhos originais em SVG, `src/bonecos.js`): o da dúvida substitui os “?” e explica cada palavra; o do gráfico explica os números do gráfico do mês e do período escolhidos; o do dinheiro, na tela Simule, avalia só o custo e a sobra da simulação (régua em `REGUA`, `src/engine.js`), sem dizer se o investimento vai render. Estilo dos emoticons animados do MSN: entram com um “pop”, somem numa nuvenzinha e voltam, pulam, piscam, e mudam de cara conforme o que dizem (feliz, em dúvida, preocupado). Técnica: SVG + Web Animations API, só `transform` e `opacity`; nada roda em laço infinito, um “diretor” faz UM boneco visível por vez fazer uma gracinha curta de tempos em tempos, pausa com a aba escondida e fica parado com “reduzir movimento” ligado. As falas ficam no fluxo da página (nunca sobre outro conteúdo), só uma aberta por vez. Teste: `npm run inicio`.

## Segurança e privacidade
**Meu cofre:** movimentos privados cifrados no aparelho; aparelho novo só entra com autorização do aparelho principal (código de conferência + senha mestra) ou com um código de acesso temporário (sem servidor, não dá para garantir uso único nem validade rígida); o proprietário do sistema não vê nada privado. Veja [docs/SEGURANCA.md](docs/SEGURANCA.md) e a página `#/privacidade`. Testes no navegador (com `npm run serve` ligado): `python3 tests/e2e_cofre.py` (dois contextos de navegador isolados, um deles com tamanho de celular — não substitui um teste em celular de verdade), `tests/e2e_leigo.py`, `tests/ui_check.py` e `tests/e2e_auditoria.py`. **Bateria de 50 testes** (43 em Node + 7 no Chrome): `npm run bateria` (com `npm run serve` ligado); ela achou e fez corrigir a injeção de fórmula no CSV exportado e a rolagem lateral com letra a 200%. **Backup completo:** em Segurança, o aparelho principal gera um texto `BK1.` que, junto com a senha ou o código de recuperação, restaura o cofre num aparelho vazio; o código de recuperação sozinho não basta. **Extrato como painel:** clique numa coluna do gráfico (ou use o teclado) para trocar o mês; os cartões têm “Ver no gráfico”; o gráfico mostra resultado, saldo, colocado, retirado, custos, cota e dólar; o período (só o mês, 3 meses ou do início até aqui) soma tudo e a composição continua fechando ao centavo (`npm run painel`). **Código de recuperação perdido ou não anotado:** em Segurança, com a senha mestra, o aparelho principal gera um novo (o antigo deixa de valer). **138 pessoas simuladas** (`npm run pessoas30`, quatro rodadas de 30 e uma quinta de 18 focada em idioma BR | US, teclado, leitor de tela, celular pequeno e letra grande; a terceira confere as contas e as falas dos bonecos contra uma conta independente; a quarta faz jornadas completas, com fuso, idioma, impressão, alto contraste e links velhos): montadas a partir das reclamações mais comuns sobre extratos e investimento em dólar (saldo que cai sem a pessoa mexer, não saber se ganhou ou perdeu, IOF e spread, resgate que parece perda, palavra difícil), com celular pequeno, letra grande, só teclado, internet fraca, sem internet, aba anônima e conferência de que nada sai do aparelho. **Testes com pessoas simuladas:** `npm run personas` repete 14 situações reais de quem usa pela primeira vez (campos vazios, quantidade negativa, CSV quebrado, duas abas, link do extrato privado).

Site estático: sem login, sem banco, sem cookies, sem rastreadores, sem dados pessoais. Política de conteúdo (CSP) restritiva. Veja `SECURITY.md`. Nenhum sistema é "100% seguro": esta demonstração reduz o risco por não guardar dado de ninguém.

## Roteiro (ideias futuras, fora do que foi entregue)
- **Comunidade segura / "Entender este termo":** glossário contextual e um canal de dúvidas moderado. Ficou de fora da entrega de propósito: aumentaria a superfície de ataque e exigiria moderação, e o desafio pede um extrato claro, não uma comunidade.
- Argon2id no lugar de PBKDF2, passkeys, backup automático para a nuvem do próprio usuário (cifrado).

## Uso de IA
Construído com apoio de inteligência artificial. Veja `AI_USE.md`.

## Licença
MIT (veja `LICENSE`). Vale para o código e para os dados fictícios.
