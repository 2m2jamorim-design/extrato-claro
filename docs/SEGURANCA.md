# Segurança do cofre: modelo de ameaças e o que o comprador precisa saber

Este documento é para quem avalia o sistema (um cliente, um auditor, uma IA revisora). Ele diz o que é protegido, contra quem, como, e **o que não é protegido**. Os testes que provam cada ponto estão em `tests/vault.test.mjs`, `tests/persistencia.test.mjs` (gravação, falha de armazenamento, corrida entre abas) e `tests/e2e_cofre.py` / `tests/e2e_auditoria.py` (dois contextos de navegador isolados, um com tamanho de celular; não substituem um teste em aparelhos reais).

## 1. Ideia central
Os dados de cada pessoa são cifrados **no aparelho dela** e nunca saem dele. O site é só código e dados públicos (cotações, regras). Não existe servidor que receba movimentos, saldos, senhas ou chaves. Por isso:
- o **proprietário do sistema** não vê o que o usuário movimenta (não recebe, não guarda, não tem chave);
- só se vê o que é comum a todos: cotações, regras, glossário e os exemplos fictícios;
- não há contador de usuários, cadastro, cookie ou telemetria.

## 2. Quem pode ver o quê
| Informação | Proprietário | Usuário master | Aparelho autorizado | Aparelho sem autorização |
|---|---|---|---|---|
| Dados públicos | vê | vê | vê | vê |
| Movimentos e extrato privado | não | sim | sim | não |
| Senha mestra, códigos | não | só o master | só o próprio aparelho | não |
| Autorizar/revogar aparelhos, trocar senha | não | sim | não | não |

## 3. Como funciona
- **Chave do cofre (VK):** aleatória, AES-256-GCM. Cifra os dados. Cada gravação usa IV novo e o AAD amarra cofre e revisão (trocar bytes ou misturar cofres é detectado).
- **Senha mestra → VK:** PBKDF2-HMAC-SHA256 com 600.000 voltas e sal de 16 bytes (mínimo recomendado pela OWASP para PBKDF2-SHA256). Política de senha segue a NIST SP 800-63B-4: comprimento (mínimo 15), lista de senhas comuns, sem regras de composição.
- **Código de recuperação:** 20 símbolos de um alfabeto de 32 (100 bits), mostrado uma vez. Guarda a VK por outro envelope.
- **Aparelho novo:** nasce sem nenhum segredo. Gera par ECDH P-256 (chave privada não extraível), mostra um *pedido* e um **código de conferência** (60 bits derivados do hash da chave pública). O master compara o código nos dois aparelhos, confirma com a senha mestra e devolve uma *autorização*: a VK cifrada só para a chave daquele aparelho (ECDH efêmero + HKDF + AES-GCM). Autorização feita para um aparelho não abre em outro (testado).
- **Código de acesso temporário (convite):** alternativa para preparar um aparelho antes. Código de 80 bits, validade dentro do envelope autenticado. **Sem servidor, nada impede que o mesmo convite e o mesmo código sejam usados mais de uma vez enquanto o convite não for revogado**: por isso o nome não promete "uso único". Revogar gira a chave.
- **No aparelho autorizado:** a VK fica guardada cifrada por duas coisas ao mesmo tempo: o código do aparelho (PBKDF2) e uma chave não extraível do navegador. Copiar o armazenamento para outro lugar não basta.
- **Revogar:** gira a VK (nova chave, novo código de recuperação). O aparelho revogado não lê o que for gravado depois. Os demais precisam ser autorizados de novo.
- **Auditoria:** histórico de ações de segurança, cifrado dentro do cofre.
- **Bloqueio:** automático por inatividade (1 a 30 min, padrão 5), manual, e espera crescente após 5 senhas erradas.
- **Anti-clickjacking:** como a hospedagem não permite o cabeçalho `frame-ancestors`, o site se recusa a funcionar dentro de iframe de outra página (testado).
- **Duas abas:** antes de gravar, a aba confere se outra aba já gravou uma revisão mais nova e incorpora os dados; se a chave foi trocada em outra aba, não sobrescreve.
- **Sincronização:** remoções são registradas (para não voltarem de outro aparelho) e conflitos de um mesmo movimento são avisados no histórico.
- **Backup completo (BK1):** o aparelho principal exporta um texto cifrado com os dados e os envelopes da senha e do código de recuperação. Num aparelho vazio, "Tenho um backup completo" o restaura; depois é preciso a senha ou o código de recuperação. O código de recuperação **sozinho não restaura nada**, porque não há servidor com cópia. Quem tiver o texto BK1 pode tentar adivinhar a senha **offline** (limitado pelos 600.000 passos do PBKDF2 e pela força da senha); por isso a senha deve ser longa, e o backup refeito depois de trocar a senha ou revogar aparelhos. O arquivo de sincronização (SN1) leva só dados e não serve como backup.
- **Armazenamento que falha:** se o navegador não guarda (aba privada, cota cheia, bloqueio), o app mostra um aviso fixo e a tela de backup continua disponível; nunca diz "salvo" sem ter conferido a gravação. A leitura e a gravação do cofre acontecem dentro de um bloqueio (Web Locks) para que duas abas não se sobrescrevam.
- **Zero rede:** a CSP (`connect-src 'self'`) impede conexões a outros endereços; o código do cofre não usa fetch. O teste e2e registra todas as requisições e exige que sejam só GET para o próprio site e que o armazenamento local não contenha nada legível.

## 4. Contra o que protege
| Ameaça | Resultado |
|---|---|
| Fornecedor/hospedagem curioso ou invadido | Só enxerga arquivos públicos. Não há dados de usuário para vazar do servidor. |
| Vazamento do arquivo cifrado (backup, nuvem) | Ilegível sem senha/código. Ataque offline é limitado pelo custo do PBKDF2 e pela força da senha. |
| Aparelho roubado, cofre fechado | Dados cifrados; precisa da senha (master) ou código + chave do navegador (aparelho). |
| Pedido de autorização interceptado | O atacante não tem a chave privada; autorização é por aparelho. Troca de chave no caminho muda o código de conferência. |
| Adulteração de dados cifrados | Detectada (AES-GCM com AAD). |
| Esquecer a senha | Código de recuperação. |

## 5. Contra o que NÃO protege (limites)
- **Vírus/malware no aparelho, ou pessoa usando o aparelho com o cofre aberto.** Mitigação parcial: bloqueio automático.
- **Código malicioso servido pelo próprio site** (ex.: conta de publicação comprometida). Mitigações: CSP sem scripts de terceiros, sem dependências, repositório com ruleset e revisão, publicação reprodutível. Em produto real: assinatura de releases e distribuição como app auditado.
- **Revogação à distância e expiração rígida de convite.** Sem servidor, quem tem uma cópia continua com ela. Um produto com servidor poderia impor isso; o preço seria o servidor passar a ver metadados.
- **Senha fraca.** A política ajuda, mas a segurança contra ataque offline é a da senha.
- **Perda de senha + código de recuperação:** dados irrecuperáveis (é uma propriedade, não um defeito: não há porta dos fundos).
- **Chaves não extraíveis do WebCrypto não impedem uso por XSS.** Por isso a CSP e a ausência de `innerHTML`.
- Sem auditoria independente. Demonstração de hackathon.

## 6. Para o cliente que compra o sistema
- **LGPD:** como o fornecedor não recebe dados pessoais, o papel dele tende a ser o de fornecedor de software, não de operador de dados (confirmar com jurídico). A organização compradora continua responsável pelos dados que seus usuários tratam e pelos aparelhos.
- **Setor financeiro regulado:** instituições sujeitas à Resolução CMN 4.893/2021 (e atualizações) têm de avaliar o fornecedor em governança de risco cibernético, continuidade e subcontratação; este modelo reduz superfície (sem nuvem), mas não substitui esses controles.
- **Perguntas que o comprador deve fazer a qualquer fornecedor:** onde ficam as chaves? o fornecedor consegue abrir os dados? existe recuperação sem a senha? como se revoga um aparelho? qual a política de atualização de dependências? há relatório de auditoria independente?
- **Evoluções recomendadas antes de produção:** (1) migrar PBKDF2 para Argon2id (preferido pela OWASP; exige biblioteca WebAssembly auditada); (2) passkeys/WebAuthn com extensão PRF onde houver suporte; (3) dupla aprovação de master para ações críticas; (4) agregados opcionais anônimos com k-anonimato, apenas com consentimento explícito; (5) auditoria externa e programa de divulgação de vulnerabilidades (já existe `/.well-known/security.txt`).

## 7. Referências consultadas
OWASP Password Storage Cheat Sheet (PBKDF2 600.000; Argon2id preferido) · NIST SP 800-63B-4 (2025) · ANPD, guia de segurança da informação para agentes de tratamento de pequeno porte (LGPD arts. 46–49) · Resoluções CMN 4.893/2021 e 5.274/2025 · Whitepaper "zero-knowledge" do Bitwarden · documentação do WebCrypto sobre chaves não extraíveis.
