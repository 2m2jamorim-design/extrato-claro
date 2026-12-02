# Como contribuir

A API em `/api` é **somente leitura**. Ninguém, nem pessoa nem IA, altera os dados por ela. Contribuições entram assim:

1. Abra uma *issue* (modelo "Sugestão (pessoa ou IA)") ou um *pull request*.
2. Diga **qual ferramenta usou** (por exemplo ChatGPT, Gemini, Claude, Radar M-GBI ou nenhuma).
3. Explique o problema e a sugestão em linguagem simples. Se for um erro de cálculo, traga o mês, o perfil e o valor esperado.
4. Para mudar código ou dados: rode `npm test`. Os testes precisam passar e `node scripts/build-api.mjs` precisa deixar a API em dia.
5. Uma pessoa revisa. Nada entra sem revisão.

## Regras do projeto
- Dados 100% fictícios. Nunca envie dado pessoal, real ou confidencial.
- Nunca inclua chaves, senhas ou segredos.
- Não adicione percentual de retorno (REG-RET-1) nem afirme "100% seguro".
- Se um dado faltar, o comportamento correto é "não foi possível calcular".
