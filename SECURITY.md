# Segurança

## Modelo
Site estático: não há servidor de dados, login central, banco de dados, formulário que envie dados nem chave de API. Tudo é calculado no navegador. Os dados do site são fictícios. Se a pessoa criar um **cofre** (`#/cofre`), os movimentos dela ficam cifrados (AES-256-GCM) só no aparelho, a entrada de aparelhos novos exige autorização do usuário master e o proprietário do sistema não consegue ver nada privado. Detalhes, limites e modelo de ameaças em [docs/SEGURANCA.md](docs/SEGURANCA.md).

## Medidas
- Política de conteúdo (CSP) restritiva via `<meta>` em `index.html` (sem scripts ou estilos inline, sem rede externa).
- Texto nunca entra na página por `innerHTML`.
- Sem dependências em tempo de execução. Sem CDN.
- API somente leitura; contribuições passam por revisão humana.
- CI roda os testes e confere se a API gerada está em dia (`.github/workflows/ci.yml`).
- Cofre local cifrado, autorização de aparelhos e revogação, com testes (`tests/vault.test.mjs`) e teste de dois aparelhos no navegador (`tests/e2e_cofre.py`), que também confere que nenhum dado é enviado pela rede.
- `dependabot` mantém as ações do GitHub atualizadas.

## Limites (ditos com clareza)
- Nenhum sistema é "100% seguro".
- Cabeçalhos HTTP (por exemplo `frame-ancestors`, HSTS) dependem do servidor. Em hospedagem que permite configurá-los, veja a seção abaixo.
- Sem servidor, não há revogação à distância nem validade rígida de convite (ver docs/SEGURANCA.md, seção 5).
- Trocar de perfil na interface é só uma demonstração; **não é controle de acesso**. Em um produto real, o controle de acesso precisa estar no servidor.

## Cabeçalhos recomendados quando a hospedagem permitir
```
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
```

## Relatar uma vulnerabilidade
Abra uma issue privada de segurança no GitHub (aba Security → Report a vulnerability) ou contate o autor. Não publique detalhes antes da correção.
