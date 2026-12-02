# Segurança

## Modelo
Site estático e demonstração com dados fictícios: não há login, banco de dados, formulário que envie dados nem chave de API. Tudo é calculado no navegador.

## Medidas
- Política de conteúdo (CSP) restritiva via `<meta>` em `index.html` (sem scripts ou estilos inline, sem rede externa).
- Texto nunca entra na página por `innerHTML`.
- Sem dependências em tempo de execução. Sem CDN.
- API somente leitura; contribuições passam por revisão humana.
- CI roda os testes e confere se a API gerada está em dia (`.github/workflows/ci.yml`).
- `dependabot` mantém as ações do GitHub atualizadas.

## Limites (ditos com clareza)
- Nenhum sistema é "100% seguro".
- Cabeçalhos HTTP (por exemplo `frame-ancestors`, HSTS) dependem do servidor. Em hospedagem que permite configurá-los, veja a seção abaixo.
- Trocar de perfil na interface é só uma demonstração; **não é controle de acesso**. Em um produto real, o controle de acesso precisa estar no servidor.

## Cabeçalhos recomendados quando a hospedagem permitir
```
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
```

## Relatar uma vulnerabilidade
Abra uma issue privada de segurança no GitHub (aba Security → Report a vulnerability) ou contate o autor. Não publique detalhes antes da correção.
