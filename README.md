# finbank-v2-web

Frontend Vue/TypeScript do FinBank V2. Este repositório é público e autossuficiente: setup, execução e testes dependem só dele. As referências a histórias (DEV-xxx) vêm da documentação interna da equipe e não são necessárias para usar o projeto.

Estado atual (DEV-060): autenticação de clientes e facilitadores (entrada, saída, troca e recuperação de senha), escolha de workspace e administração de clientes pelo facilitador (DEV-021); abertura de conta pela turma, acompanhamento da solicitação com a credencial de consulta, e situação da conta, saldo e extrato do cliente (DEV-033); menu da turma com solicitações (filtro, aprovação e rejeição) e configurações (política de aprovação, código de inscrição e data do ambiente) para o facilitador (DEV-034); conta do cliente pelo facilitador, com situação, histórico de bloqueios, saldo, extrato, bloqueio e desbloqueio e crédito educacional (DEV-035); preparação de turma nova a partir de seed, com as credenciais temporárias mostradas uma vez (DEV-036); integridade da turma pelo facilitador (reconciliar, divergências, bloqueios de integridade e execuções, sem liberação) e avisos de bloqueio de integridade na conta do cliente, na área do cliente e no PIX (DEV-045); BR Code estático: receber com código (Copia e Cola e imagem QR) e pagar por Copia e Cola ou por imagem de QR, com a modalidade no histórico e no comprovante (DEV-050); modo educacional da turma pelo facilitador (DEV-052); PIX Automático do cliente (pedir como recebedor, aprovar com limite, rejeitar e cancelar, competências com ajuste de valor) e notificações com contagem de não lidas (DEV-060). Sem reset de turma. O navegador nunca é autoridade: a API decide cada operação, e esconder um botão não substitui a recusa dela.

| Rota | Tela |
|---|---|
| `/` | Código da turma e atalho do facilitador |
| `/t/:alias` | Entrada do cliente (link direto da turma), com links para abrir conta e acompanhar solicitação |
| `/t/:alias/abrir-conta` | Abertura de conta; resultado (aprovada ou pendente, com a credencial de consulta mostrada uma vez) na mesma rota |
| `/t/:alias/solicitacao` | Acompanhamento da solicitação pelo número e pela credencial de consulta |
| `/facilitador` | Entrada do facilitador |
| `/inicio` | Sua conta: situação, saldo e extrato com "Carregar mais" |
| `/inicio/pix/receber` | Receber com código: chave própria e valor opcional; Copia e Cola com botão copiar e imagem QR |
| `/inicio/pix/codigo` | Pagar com código: colar o Copia e Cola ou escolher uma imagem de QR; revisão, valor editável, confirmação e resultado |
| `/inicio/pix/automatico` | PIX Automático: autorizações como pagador e como recebedor, filtros de papel e situação, "Carregar mais" |
| `/inicio/pix/automatico/nova` | Pedir autorização (recebedor): chave do pagador, descrição, valor padrão, limite sugerido, dia de vencimento e período |
| `/inicio/pix/automatico/:authorizationId` | Autorização: termos, outra parte mascarada, aprovar com limite, rejeitar ou cancelar (com confirmação) e competências com ajuste de valor |
| `/inicio/notificacoes` | Notificações: lista com filtro de não lidas, abrir (marca como lida e leva à autorização) e marcar todas como lidas |
| `/facilitador/workspaces` | Workspaces do facilitador, com "Preparar nova turma" |
| `/facilitador/workspaces/nova` | Preparação de turma nova a partir de seed (alias, modalidade, clientes, crédito inicial); resultado com as credenciais uma vez |
| `/facilitador/workspaces/:workspaceId` | Turma: clientes (com o menu da turma) |
| `/facilitador/workspaces/:workspaceId/clientes/:customerId` | Turma: conta do cliente (situação, histórico, saldo, extrato, bloqueio e crédito) |
| `/facilitador/workspaces/:workspaceId/solicitacoes` | Turma: solicitações de abertura, com filtro, aprovação e rejeição |
| `/facilitador/workspaces/:workspaceId/configuracoes` | Turma: política de aprovação, código de inscrição e data do ambiente |
| `/facilitador/workspaces/:workspaceId/integridade` | Turma: reconciliar (com confirmação), divergências em reais, bloqueios de integridade ativos e encerrados e execuções; nenhuma ação de liberação |
| `/facilitador/workspaces/:workspaceId/modo-educacional` | Turma: modo educacional vigente (modo, ambiente, revisão, escolha, quantos defeitos valem e aviso de versão do catálogo) e mudança para o padrão, laboratório por código, todos os permitidos (com confirmação) ou seleção controlada |
| `/senha` | Troca de senha |
| `/recuperar` | Troca obrigatória após credencial temporária |

- **Data do ambiente:** `YYYY-MM-DD` tratada como texto (`15/06/2030`), sem `Date`, para não depender do fuso do navegador. Escritas com revisão enviam a revisão vigente; um conflito recarrega o valor atual e nada é reenviado.
- **Crédito:** o valor digitado (`150,07` ou `150.07`) vira o texto do contrato sem ponto flutuante. Cada intenção leva uma `Idempotency-Key` gerada no navegador e guardada só na página; uma nova tentativa da mesma intenção repete a chave, e mudar o valor ou a justificativa gera outra. O saldo é sempre relido da API. O e-mail do cliente na página da conta vem da lista, só em memória; ao recarregar, aparece "este cliente".
- **Dinheiro:** valores chegam da API como texto decimal (`150.07`) e são apresentados (`R$ 150,07`) só por manipulação de texto, sem número de ponto flutuante; o sinal da linha vem da direção. O cursor do extrato é opaco: a interface só repassa o `nextCursor` recebido.
- **Mesma origem:** `/api/` vai à API por proxy (nginx na imagem; Vite em `dev` e `preview`, com `API_PROXY_TARGET`, padrão `http://127.0.0.1:13000`). O `Host` original é preservado. Sem CORS.
- **Segredos:** a sessão fica no cookie `HttpOnly`; token CSRF, senha e credencial temporária só em memória, nunca em URL, armazenamento do navegador ou console. Escritas não são reenviadas automaticamente.
- **BR Code:** a API gera, interpreta, resolve o destinatário e decide; a interface só mostra e desenha. A imagem QR é um SVG montado pelo template a partir do payload devolvido (sem HTML injetado, sem `data:` nem `blob:`), com o próprio Copia e Cola como alternativa textual. A imagem escolhida para pagar (PNG ou JPEG até 2 MB, conferidos pelos bytes iniciais) é lida no navegador, por `createImageBitmap` e canvas, e nunca é enviada nem guardada: só o texto lido vai para a interpretação, que valida tudo de novo. A revisão mostra o destinatário resolvido pela API, nunca o nome escrito no código; o valor sugerido é editável. A confirmação segue o PIX por chave: uma `Idempotency-Key` por intenção revisada, repetida só quando a resposta não chega; ler a mesma imagem de novo só interpreta, sem criar intenção. O código lido fica só em memória.
- **Imagem:** o nginx envia CSP restrita e `no-store` no HTML, e sobe mesmo sem a API.
- **Integridade:** reconciliar pode bloquear contas ou congelar a turma; a tela só dispara, mostra e investiga. A liberação é do operador, pela linha de comando da API: não há botão, rota nem chamada de liberação na interface. As divergências chegam como texto decimal com sinal (`-0.07`) e são apresentadas (`-R$ 0,07`) sem ponto flutuante. Uma resposta perdida mostra que reconciliar de novo é seguro. `integrityHold` (conta do cliente e saldo do cliente) aparece separado da situação da conta: o bloqueio do facilitador e o de integridade são independentes; com ele, o crédito e o envio de PIX ficam indisponíveis na tela, e a API continua sendo quem recusa (`INTEGRITY_HOLD`).
- **PIX Automático:** a API decide papel, estado, limites e cobranças; a tela mostra as ações que o papel e o estado permitem e exibe sempre a recusa da API. A solicitação leva uma `Idempotency-Key` por intenção, repetida só quando a resposta não chega. Aprovação, rejeição e cancelamento pedem confirmação; se a outra parte agiu antes, a tela recarrega e avisa. Valores em texto decimal, sem ponto flutuante. A outra parte aparece como a API devolve (mascarada).
- **Notificações:** o texto é montado pela interface só com o tipo e as referências (nunca texto do servidor nem nome da outra parte); tipo desconhecido vira um aviso genérico. A contagem de não lidas é consultada a cada 30 s só com sessão de cliente, pausa com a aba oculta, consulta ao voltar, para ao sair e mantém o último valor em falha; é só um aviso, e a lista vem sempre da API. O link do cabeçalho tem o rótulo visível como início do nome acessível ("Notificações 2 não lidas"), e a mudança é anunciada sem interromper.
- **Modo educacional:** a API autoriza, valida o código pelo hash e decide quais defeitos valem; a tela só mostra e envia. Cada mudança leva a revisão exibida; um conflito recarrega o estado atual sem reenviar. O código de laboratório é tratado como segredo: só no campo e no corpo do envio, normalizado (sem espaços nas pontas, em maiúsculas), apagado depois de qualquer resposta e ao sair da página, nunca em URL, armazenamento, título ou console; a recusa não repete o valor. Os defeitos da seleção controlada aparecem só pelos identificadores opacos devolvidos pela API, sem nome nem descrição.

## Seletores estáveis

`data-testid` é contrato para automação; mudanças são registradas aqui. Campos e erros seguem `field-<campo>` e `error-<campo>`; os tipos de chave PIX seguem `pix-key-type-<TIPO>` no cadastro, `pix-type-<TIPO>` no envio e `receive-key-<TIPO>` em receber com código e `auto-type-<TIPO>` na solicitação de PIX Automático (CPF, PHONE, EMAIL, RANDOM); os filtros de período seguem `<prefixo>-filter`, `<prefixo>-apply` e `<prefixo>-clear`, com os campos `field-<prefixo>-from` e `field-<prefixo>-to` (prefixos `statement` e `pix-history`; status em `field-pix-history-status`); o filtro de situação dos bloqueios de integridade segue `holds-filter-<SITUAÇÃO>` (ACTIVE, RELEASED, ALL); com os campos alias, email, lab-code, password, current-password, new-password, repeat-password, name, cpf, birth-date, phone, enrollment-code, request-id, status-credential, new-date, status-justification, credit-amount, credit-justification, new-alias, customers, initial-credit, auto-payer-key, auto-description, auto-default-amount, auto-suggested-limit, auto-due-day, auto-start-date, auto-end-date, auto-approved-limit e occurrence-amount.

<!-- seletores -->
`account-blocked` `account-status` `alias` `alias-form` `approve` `area-link` `back-to-account` `balance` `cancel` `change-clock` `change-status` `clock-date` `clock-form` `clock-saved` `clock-section` `close` `confirm` `confirm-question` `copy` `copy-all` `countdown` `credential` `credential-expiry` `credentials-notice` `credit` `credit-form` `credit-notice` `credit-refused` `customer` `customer-account-link` `customer-area` `customer-label` `customer-pix-keys` `customer-pix-keys-empty` `customer-status` `customers` `customers-link` `dialog` `divergence` `divergence-customer` `divergence-difference` `divergence-ledger` `divergence-recorded` `divergence-sum` `divergence-total` `divergence-type` `divergences` `education-active` `education-change` `education-choice-all` `education-choice-controlled` `education-choice-lab` `education-choice-none` `education-current` `education-defect` `education-defects` `education-environment` `education-form` `education-mode` `education-no-defects` `education-preset` `education-revision` `education-save` `education-saved` `education-stale` `empty` `enrollment-code` `enrollment-section` `enrollment-status` `enter-link` `entry-amount` `entry-date` `entry-direction` `entry-type` `error-pix-code` `error-pix-code-image` `error-pix-type` `error-receive-key` `facilitator-link` `field-pix-code` `field-pix-code-image` `field-pix-history-status` `history` `history-empty` `history-item` `hold` `hold-customer` `hold-justification` `hold-reason` `hold-scope` `hold-status` `holds` `holds-empty` `holds-more` `home-link` `integrity-hold` `integrity-intro` `integrity-link` `issue-code` `issue-credential` `load-more` `login-form` `login-link` `logout` `logout-all` `menu-customers` `menu-education` `menu-integrity` `menu-requests` `menu-settings` `message` `modality` `modality-isolated` `modality-shared` `mode-automatic` `mode-manual` `nav-change-password` `no-account` `notice` `onboarding-approved` `onboarding-form` `onboarding-link` `onboarding-pending` `onboarding-status` `password-form` `pix-change` `pix-code-form` `pix-code-link` `pix-code-read` `pix-completed` `pix-confirm` `pix-form` `pix-history` `pix-history-amount` `pix-history-date` `pix-history-details` `pix-history-empty` `pix-history-item` `pix-history-link` `pix-history-modality` `pix-history-status` `pix-integrity-hold` `pix-key` `pix-key-count` `pix-key-create` `pix-key-date` `pix-key-delete` `pix-key-form` `pix-key-list` `pix-key-notice` `pix-key-text` `pix-keys-blocked` `pix-keys-empty` `pix-keys-full` `pix-keys-link` `pix-payer-blocked` `pix-payment-link` `pix-print` `pix-receipt` `pix-receipt-amount` `pix-receipt-attempt` `pix-receipt-id` `pix-receipt-link` `pix-receipt-missing` `pix-receipt-modality` `pix-receipt-recipient` `pix-receipt-status` `pix-receive-link` `pix-recipient` `pix-recipient-document` `pix-rejected` `pix-replayed` `pix-result` `pix-review` `pix-review-again` `pix-review-amount` `pix-review-modality` `pix-review-section` `pix-suggested-amount` `pix-unknown` `policy-form` `policy-saved` `policy-section` `preparation-form` `prepare` `prepare-workspace-link` `prepared-alias` `prepared-credential` `prepared-customer` `prepared-customers` `prepared-email` `prepared-workspace-link` `problem` `qr-image` `receive-amount-shown` `receive-blocked` `receive-code` `receive-copy` `receive-copy-status` `receive-form` `receive-generate` `receive-keys-link` `receive-merchant` `receive-no-key` `receive-result` `reconcile` `reconcile-consistent` `reconcile-divergent` `reconcile-no-new-holds` `reconcile-result` `reconcile-unknown` `reject` `release-note` `request` `request-email` `request-filter` `request-id` `request-name` `request-status` `requests` `requests-empty` `retry` `revoke-code` `run` `run-purpose` `run-result` `run-toggle` `run-trigger` `runs` `runs-empty` `runs-more` `save-policy` `seed` `statement` `statement-empty` `statement-item` `status-credential` `status-form` `status-link` `submit` `toggle-status` `workspace` `workspace-archived` `workspace-menu` `workspaces` `workspaces-link`


PIX Automático e notificações (DEV-060): `adjust-cancel` `adjust-confirm` `adjust-form` `approve-form` `authorization` `authorization-counterpart` `authorization-description` `authorization-details` `authorization-filter` `authorization-filter-apply` `authorization-limit` `authorization-role` `authorization-status` `authorizations` `authorizations-empty` `auto-action-result` `auto-approve` `auto-cancel` `auto-counterpart` `auto-decide` `auto-default-amount` `auto-description` `auto-end` `auto-limit` `auto-missing` `auto-reject` `auto-request-form` `auto-request-result` `auto-request-submit` `auto-requested` `auto-result-link` `auto-role` `auto-start` `auto-status` `auto-terms` `auto-unknown` `back-to-list` `dialog-cancel` `dialog-confirm` `dialog-question` `error-auto-type` `field-auto-role` `field-auto-status` `field-unread-only` `nav-notifications` `notification` `notification-open` `notification-text` `notification-unread` `notifications` `notifications-empty` `notifications-link` `occurrence` `occurrence-adjust` `occurrence-amount` `occurrence-competence` `occurrence-due` `occurrence-operation` `occurrence-status` `occurrences` `occurrences-empty` `pix-automatic-link` `pix-automatic-new-link` `read-all` `read-all-result` `unread-announcement` `unread-count`
<!-- /seletores -->

## Runtime e versões

| Item | Versão |
|---|---|
| Node.js | 24.21.0 (`.nvmrc`; `engines: >=24.15.0 <25`) |
| npm | 11.19.0 (`packageManager`), lockfile versionado |
| Vue / `vue-router` | 3.5.45 / 4.6.5 (linha 4: a 5 declara ferramentas de build como dependências de produção) |
| Pact (`@pact-foundation/pact`, só desenvolvimento) | 17.1.4 |
| Vite / `@vitejs/plugin-vue` | 8.3.7 / 6.0.10 |
| TypeScript / `vue-tsc` / `@vue/tsconfig` | 6.0.3 / 3.3.14 / 0.9.1 |
| Vitest / `@vue/test-utils` / jsdom / axe-core | 4.1.12 / 2.5.1 / 30.1.3 / 4.14.0 |
| ESLint / `@eslint/js` / `typescript-eslint` / `eslint-plugin-vue` / `@vue/eslint-config-typescript` / `globals` | 10.15.0 / 10.0.1 / 8.72.2 / 10.12.1 / 14.9.0 / 17.14.0 |
| Cypress / `start-server-and-test` | 16.3.0 / 3.0.13 |
| `uqr` (gera a matriz do QR; MIT, sem dependências) | 0.1.3 |
| `jsqr` (lê o QR de uma imagem; Apache-2.0, sem dependências; carregado só ao escolher uma imagem) | 1.4.0 |

Dependências fixadas com versão exata (`.npmrc`: `save-exact=true`, `engine-strict=true`). Vitest alinhado com `finbank-v2-api`.

## Comandos

```sh
npm ci              # instala exatamente o lockfile
npm run dev         # servidor de desenvolvimento Vite
npm run lint        # ESLint (Vue essential + TypeScript), --max-warnings 0
npm run typecheck   # vue-tsc --build (app, testes, configs e Cypress)
npm run build       # typecheck + vite build em dist/
npm run preview     # serve dist/ localmente
npm test            # vitest run (jsdom)
npm run test:e2e    # build + vite preview (127.0.0.1:4173) + Cypress no navegador
npm run test:contract    # contrato do consumidor (Pact): regrava pacts/
npm run test:e2e:stack   # jornada real contra o Compose (veja abaixo)
npm run audit:prod  # npm audit --omit=dev --audit-level=high (requer rede)
npm run verify      # audit:prod + lint + typecheck + test + build (requer rede)
```

`npm test`, `test:contract` e `test:e2e` não precisam da API: usam respostas simuladas.

## Dependências e auditoria (DEV-013)

`npm run verify` começa por `audit:prod`, que falha com qualquer aviso alto ou crítico em dependências de produção. O passo consulta o registro do npm: sem rede, o `verify` falha nesse ponto, e um aviso publicado depois pode fazê-lo falhar sem mudança de código.

Overrides em `package.json`, restritos ao pacote que puxa a versão afetada (nunca globais) e com versões publicadas há pelo menos 7 dias quando adotadas:

| Pacote que puxa | Override | Motivo |
|---|---|---|
| `js-beautify` (`@vue/test-utils` 2.5.1) | `glob` 14.0.6, e `minimatch` 11.0.8 dentro dele | `glob` 13.0.7 e `minimatch` 10.2.6 afetados por avisos moderados |
| `editorconfig` (`js-beautify`) | `minimatch` 11.0.8 | `minimatch` 10.2.6 afetado por aviso moderado |
| `@typescript-eslint/typescript-estree` (`typescript-eslint` 8.72.2, `eslint-plugin-vue`) | `minimatch` 11.0.8 | idem; é a versão usada por `typescript-eslint` 8.73.0 e pelo ESLint |

Compatibilidade verificada com as suítes, o E2E e a CLI do `js-beautify` com `.editorconfig` e padrão glob (resolução de seções idêntica à da versão anterior). Ao atualizar `@vue/test-utils` ou `typescript-eslint`, remova o override correspondente se a nova versão já trouxer a dependência corrigida e confirme com `npm audit` e `npm ls glob minimatch`. Situação na adoção: `npm audit` sem avisos (produção e desenvolvimento). Não usar `npm audit fix`: as correções sugeridas rebaixam dependências diretas.

## E2E

- **`test:e2e`** (`cypress/e2e/`): navegador real, build servido por `vite preview` e API interceptada. Cobre as jornadas, teclado, foco, axe com contraste em cada tela e estado, e a ausência de segredos em URL, armazenamento e console.
- **`test:e2e:stack`** (`cypress/stack/`): jornadas reais contra o Compose, com a CSP do servidor ativa: entrada e senhas (`journey.cy.ts`); preparação de turma pela tela e primeiro acesso de um cliente (`workspace-preparation.cy.ts`); conta do cliente pelo facilitador (`customer-account.cy.ts`: crédito definitivo, bloqueio e desbloqueio); turma pela interface do facilitador (`workspace.cy.ts`: política, código, aprovação, rejeição e data, restaurados ao fim); abertura de conta automática e pendente, acompanhamento, saldo e extrato (`onboarding.cy.ts`, que prepara política, código de inscrição, aprovação e crédito pela API com a sessão do facilitador e devolve a política a `AUTOMATIC`); PIX por chave de ponta a ponta (`pix-payment.cy.ts`: crédito, chave, PIX concluído com comprovante, tentativa recusada sem lançamento e crédito do recebedor; revoga um código de inscrição vigente antes das aberturas); chaves PIX do cliente e consulta pelo facilitador (`pix-keys.cy.ts`: cadastro, exclusão, conta bloqueada que exclui mas não cadastra; revoga um código de inscrição vigente antes da abertura e desfaz o bloqueio ao fim); BR Code de ponta a ponta (`br-code.cy.ts`: um cliente gera um código de R$ 10,00; outro paga por Copia e Cola com o valor alterado e por imagem de QR gerada no próprio teste a partir do código mostrado; histórico do pagador e extrato do recebedor com a modalidade; revoga um código de inscrição vigente antes das aberturas); modo educacional da turma (`educational-mode.cy.ts`: leitura, todos os permitidos e volta ao padrão, código desconhecido recusado e conflito provocado por uma gravação direta na API; termina no padrão); PIX Automático de ponta a ponta com o worker (`pix-automatic.cy.ts`: dois clientes novos; o pagador cadastra a chave de e-mail e recebe crédito; o recebedor pede três autorizações; o pagador aprova duas com limite menor e rejeita uma; o recebedor cancela uma ativa; o facilitador leva a data da turma ao vencimento e pede uma varredura pela API; a competência é paga pelo worker, com saldos, operação e notificações nas duas partes, esperadas por condição; marca todas como lidas e cancela a autorização paga ao fim; revoga um código de inscrição vigente antes das aberturas e **avança a data da turma**); integridade da turma (`integrity.cy.ts`: reconciliar uma turma consistente pela tela e ver a execução; grava uma evidência de reconciliação; divergência só por ajuste do dono do banco, coberta pelo contrato). As jornadas trocam senhas: rode-as uma vez por projeto novo. Ao terminar, `scripts/cleanup-advice.sh` do `finbank-v2-infra` mostra o que o projeto descartável deixou no Docker e os comandos de limpeza (só recomenda). **Altera senhas e a data da turma e cria turmas, clientes, solicitações, códigos de inscrição, créditos, autorizações e pagamentos** no projeto: use um projeto descartável. Prepare com `scripts/admin.sh` do `finbank-v2-infra` e informe `STACK_URL`, `STACK_ALIAS`, `STACK_CUSTOMER_EMAIL`, `STACK_FACILITATOR_EMAIL` e `STACK_PASSWORD` (a mesma para os dois).
- **Binário:** o npm 11 bloqueia o install script, então o binário é instalado com `npx cypress install`.
- **VS Code:** os scripts removem `ELECTRON_RUN_AS_NODE`, exportada pelos terminais da extensão do VS Code.
- **Artefatos:** screenshots de falha ficam em `cypress/screenshots/`, ignorado pelo Git.

## Contrato com a API (Pact)

`contract/` descreve as requisições que a interface faz e o que ela lê das respostas; `npm run test:contract` regrava `pacts/finbank-v2-web-finbank-v2-api.json`, versionado. Depois de mudá-lo, copie-o para `test/contract/pacts/` do `finbank-v2-api`, que o verifica contra a API real; o `verify.sh` do `finbank-v2-infra` acusa cópias diferentes. Usa binário nativo de dependência opcional; sem suporte à plataforma, só este comando não roda. A telemetria do pacote fica desligada.

**Qualidade:** ESLint com `--max-warnings 0`, typecheck estrito, Vitest e PostgreSQL real nos testes de integração. Os testes cobrem o comportamento correto. Não há meta percentual de cobertura.

## Acessibilidade

Idioma `pt-BR`, landmarks e um `h1` por tela; ao trocar de tela o foco vai ao título, e em erro ao primeiro campo; erros são anunciados; diálogos nativos prendem o foco e o devolvem. axe roda no jsdom (sem contraste) e no navegador (com contraste). Verificação automatizada não substitui leitor de tela.

## Imagem Docker (DEV-004)

`Dockerfile` multi-stage: `node:24.21.0-bookworm-slim` executa `npm ci` e `npm run build`, e `nginxinc/nginx-unprivileged:1.30.6-alpine` serve o `dist/` na porta 8080, sem root (`nginx.conf`, com proxy de `/api/` para `http://api:3000`). O `.dockerignore` exclui `node_modules`, `dist`, `.env` e Git. Orquestração em `../finbank-v2-infra`.
