# Compra na Planta · Sonho & Mar Imóveis

App para a documentação de compra de imóvel na planta:

1. A equipe gera um link por venda (empreendimento, unidade, condição de pagamento).
2. O cliente pode ler documentos localmente, escolher sugestões e completar os dados. O recebimento pela equipe permanece desativado.
3. No painel, a equipe confere a ficha, exporta (JSON, CSV, pacote para agente preencher o site da construtora) e gera a ficha em HTML no modelo de cada construtora para impressão.

## Etapas

| Etapa | Entrega | Situação em 13/12/2026 |
|----|----------|--------|
| 1 | Login e empreendimentos da Central de Lançamentos | PR #1 em produção |
| 2 | Venda, convite com expiração, banco e bucket privado | PR #3 em produção |
| 3 | Pasta do comprador e abertura pelo link real | Integra #2, #4 e #5 com código separado. Envio bloqueado |
| 4 | Verificação do comprador, documentos privados, leitura e envio | Código de acesso e leitura local disponíveis. Recebimento pendente |
| 5 | Painel de conferência, exportação e preenchimento assistido | Pendente |
| 6 | Ficha HTML por construtora para impressão | Modelos de demonstração. Falta validar os originais |

### Critérios para a próxima entrega

- Antes de receber documentos reais, separar o acesso ao banco do CRM, validar o firewall e aprovar prazos de guarda por finalidade. Documentar responsável, fundamento, início da contagem e exceções. Manter a eliminação automática desligada.
- Confirmar o comprador por um canal previamente verificado antes de revelar dados da venda. Limitar tentativas, expirar o código e invalidar a autorização quando o convite for revogado. Sem canal confirmado, encaminhar à equipe.
- Configurar a lista exigida por construtora e tipo de compra. Começar pela identificação, comprovante de residência e estado civil. Solicitar dados do cônjuge e renda quando aplicável. Explicar o uso antes da coleta.
- Validar conteúdo, tamanho e quantidade no servidor, isolar arquivos até a inspeção e testar a corrida com a eliminação descrita abaixo. A leitura deve sugerir campos com origem identificável, preservar edições e pedir confirmação antes do envio.
- Testar com dados fictícios a sequência de revisão, exportação mínima para o agente e impressão no modelo da construtora. Exigir conferência humana antes de transmitir a proposta ao portal.

## Convite do cliente

- Link pessoal com código de oito dígitos e validade. O cliente abre a "pasta do comprador": capa em 3D, fundo azul com os empreendimentos publicados passando quase transparentes (fade e zoom lento) e parallax.
- Em Identificação ou Documentos, abra **Preencher a partir de um documento**, selecione o tipo e escolha os arquivos. Fotos e páginas digitalizadas usam Tesseract em português. PDF com camada de texto usa PDF.js. O navegador busca o leitor no próprio domínio sob demanda.
- Limites por leitura de seis páginas e 8 MB por arquivo. O reconhecimento depende da nitidez e de rótulos legíveis. Não comprova identidade ou autenticidade. Teste com dados fictícios.
- O comprador marca as sugestões que deseja usar. Campos existentes são preservados. Fechar ou atualizar a página perde as edições. O leitor não envia os arquivos nem os dados extraídos.
- A demonstração em `/convite/demonstracao` existe só fora da produção e usa o mesmo leitor.
- `GET /api/vitrine` é público e só devolve nome, bairro/cidade e imagens já públicas do bucket `lancamentos` de empreendimentos publicados.
- Respeita "reduzir movimento" do sistema.

## Stack

- React 19 + Vite + TypeScript + Tailwind 4 (identidade Sonho & Mar: Atlântico, Oceano, Maré, Areia, Creme, Névoa; Playfair Display + Inter) e `motion` para animações (carregado só na tela do cliente).
- Funções da Vercel em `api/`, com código de servidor em `lib/server/`.
- Supabase do CRM (`jgjwnjlkgaswbnhysmdt`), acessado **somente pelo servidor** com a service role. O navegador nunca recebe chave do Supabase.

## Segurança (mesmo padrão da segunda fase do CRM)

- Painel só para admin: senha em `COMPRA_ADMIN_PASSWORD`, sessão em cookie HttpOnly/Secure/SameSite=Strict assinado com HMAC (`COMPRA_SESSION_SECRET`), validade de 12 h.
- Gravações exigem Origin exato do app e token CSRF vinculado à sessão (`X-CSRF-Token`).
- Login com limite atômico de tentativas por IP e global, usando as funções SQL `crm_limite_consumir`/`crm_limite_zerar` já existentes no projeto (chaves com prefixo `cnp:`). IP pseudonimizado com HMAC.
- Sem configuração completa, o acesso falha fechado (503).
- Documentos pessoais (estrutura do PR #3): bucket privado, links assinados de curta duração, nada público.

## Vendas e convites do cliente

- No painel, tocar num empreendimento abre as unidades, a **Nova venda** e as vendas já abertas.
- Nova venda: unidade (ou a definir), nome e WhatsApp do cliente e validade do link (3, 7, 15 ou 30 dias).
- O convite exige um código e um link (`/convite#<token>`). O token tem 32 bytes aleatórios, aparece uma única vez e fica depois do `#`, então não vai para logs de acesso nem para o Referer. O banco guarda o HMAC-SHA-256 do par, no campo existente. A emissão e a renovação mostram o código no painel uma única vez. A mensagem preparada para o WhatsApp contém apenas o link e a saudação. Após confirmar a identidade, comunique o código por outro canal já verificado, por exemplo por telefone. Sem essa confirmação, suspenda a entrega.
- O código é reutilizável enquanto o convite estiver ativo. A equipe controla a entrega. O sistema ainda não comprova automaticamente a posse do telefone. A renovação ou o cancelamento invalida o par nas próximas aberturas. A tela já aberta precisa de nova validação no servidor a cada operação futura com documentos.
- Publicação: configurar `COMPRA_CONVITE_SECRET` com 32 bytes aleatórios por ambiente, sem reutilizar a chave de sessão. A troca da chave invalida os convites do ambiente. Antes da transição, identificar convites antigos, revogá-los e reemitir os necessários. Verificar se versões antigas ainda estão acessíveis. Um convite anterior, sem código, não abre nesta versão. Não publicar o PR #4 isoladamente.
- Venda e primeiro convite nascem juntos numa só transação (`compra_criar_venda_com_convite`), com chave de idempotência gerada pelo painel. Repetir o mesmo envio devolve a venda existente **sem mexer em convite**: o link entregue continua valendo e um link cancelado continua cancelado. O link original não volta (só o hash fica no banco); para recuperar, o administrador gera um novo link de forma explícita.
- Envio com resultado incerto (rede caiu, erro do servidor, página recarregada, painel fechado): o painel guarda só a chave do envio, no `sessionStorage` da aba, por até 24 h, sem nome, telefone, link ou token. Antes de enviar de novo (e ao reabrir o painel), pergunta ao servidor (`consultar_envio`) se aquela chave já criou a venda; se criou, mostra a venda e oferece gerar novo link, sem duplicar.
- Um convite aberto por venda. Criar, renovar (`compra_criar_convite`), cancelar (`compra_cancelar_convites`) e abrir (`compra_abrir_convite`) travam a venda primeiro e o convite depois. A abertura confere validade com `clock_timestamp()` **depois** das travas: convite que expira durante a espera não abre. Venda encerrada ou em eliminação não recebe link novo e seus links deixam de abrir (também barrado por gatilho no banco).
- A abertura pelo cliente (`POST /api/convite`) confere método, Origin, tamanho, JSON e formato do token e do código antes de qualquer consulta. Consome os limites por IP (30 em 15 min) e por convite (5 em 15 min), incluindo aberturas bem-sucedidas. Responde igual para link inexistente, expirado, cancelado ou de venda encerrada.
- Todas as rotas aceitam só `application/json`, medem o corpo efetivo e recusam campos inesperados. Os logs registram só contexto de uma lista fechada, código de erro validado e um identificador de diagnóstico (devolvido na resposta de erro); nunca a mensagem original da exceção.
- Permissões mínimas: RLS ligado e nenhuma política nas 6 tabelas; nada para `anon`/`authenticated`; para a `service_role`, gravação por coluna (em `compra_convites`, atualização só de `revogado_em`, `ultimo_acesso_em` e `acessos`). Os privilégios gerais da `service_role` no CRM não mudam.

### LGPD: retenção, bloqueios e eliminação

- Nada é apagado automaticamente. Prazos de retenção ficam em `compra_retencao`, vazios até aprovação (quem aprovou, quando e fundamento).
- `compra_bloqueios_legais`: obrigação de conservação, disputa contratual ou outra necessidade legal. Bloqueio ativo impede começar e concluir a eliminação.
- `lib/server/eliminacao.ts` (sem rota nem botão ainda): exige venda encerrada, sem bloqueio e com prazo aprovado e cumprido, ou exceção com quem autorizou e fundamento. Marca a venda como "eliminação em andamento" (não reabre, não recebe convite nem documento), apaga os arquivos no Storage e só então o banco confere que nada sobrou, apaga os registros dos documentos e remove os dados pessoais. Pedido já concluído devolve o resultado anterior sem refazer nada. Códigos distintos: `retencao_nao_cumprida`, `bloqueio_legal`, `venda_incompativel`, `arquivos_restantes`, `pedido_inexistente`, `invalido`, `falha`.
- Depois da eliminação ficam empreendimento, unidade, status e datas. A venda fica **pseudonimizada, não anônima**: esses dados ainda permitem reidentificar por cruzamento com o CRM. O motivo é uma categoria (sem texto livre) e a lista de caminhos é limpa ao concluir.

### Requisitos obrigatórios para a futura rota de upload

O Storage roda fora da transação do banco, então a rota de upload precisa:

1. Antes de enviar, conferir no banco que a venda aceita documento (aberta, sem eliminação em andamento, dados não removidos).
2. Gravar o arquivo sob `<venda_id>/<uuid>.<ext>` e só depois inserir o registro em `compra_documentos`.
3. Se o registro for recusado (o gatilho barra venda em eliminação) ou falhar, **apagar o arquivo recém-enviado** antes de responder.
4. Ter teste de concorrência upload x eliminação. Hoje a conclusão da eliminação recusa se achar arquivo sob o prefixo da venda, mas um upload que termine entre essa conferência e o fim da transação só é desfeito pelo passo 3. A integração ainda não foi testada porque o upload não existe.

### Migração e reversão

- Tabelas `compra_vendas`, `compra_convites`, `compra_documentos`, `compra_retencao`, `compra_bloqueios_legais`, `compra_eliminacoes` e bucket privado `compra-documentos`: migração em `supabase/migrations/20261212190000_compra_vendas_convites.sql`, **aplicada somente com autorização**, numa única transação, com `lock_timeout` de 5 s para não enfileirar gravações do CRM. Enquanto não for aplicada, o painel mostra as unidades e avisa que as vendas estão pendentes.
- Reversão em `supabase/reversao/` (fora da pasta de migrações), dois scripts completos e independentes: `A_antes_de_dados_reais` (recusa se houver qualquer dado) e `B_apos_uso` (exige confirmação explícita, contagem e código de B0). Ambos travam só as tabelas `compra_*` antes de conferir, recusam arquivo no bucket, e o B recusa eliminação pendente ou bloqueio legal ativo. Antes de apagar qualquer arquivo para usar o B, é obrigatório rodar `B0_conferencia_previa` (somente leitura): ela lista bloqueios legais, obrigações de conservação, eliminações pendentes e o que precisa ser exportado, e dá PARE, DECIDIR/EXPORTAR ou LIBERADO. Fora do PARE, emite um código que o B exige e recalcula; o B recusa se o conteúdo de qualquer uma das seis tabelas mudar. O código SHA-256 de 64 caracteres não cobre o conteúdo físico do Storage. Mantenha as gravações interrompidas, confira a exportação antes de excluir arquivos e execute B0 e B da mesma revisão.

## Variáveis de ambiente (Vercel)

Veja `.env.example`. Todas são só de servidor; não use prefixo `VITE_`.

## Deploy e previews

`vercel.json` tem o Ignored Build Step da economia: previews só são gerados quando a mensagem do commit contém `[vercel-preview]`. Produção sempre gera.

## Comandos

```bash
npm install
npm test        # testes de sessão, CSRF, login e normalização
npm run build   # testes + typecheck + build
```

## Reutilização de cadastro e assinatura

Em Nova venda, a equipe busca pelo nome (mínimo de três letras) ou telefone brasileiro completo. O endpoint administrativo POST /api/cadastros exige sessão, origem e CSRF, aplica limite de consultas e restringe a busca aos 12 resultados mais recentes de cada fonte. Só após seleção e nova conferência do resultado o painel recebe o contato completo. O CRM fornece nome, telefone e e-mail. Os formulários de pessoa física de locatário, locador e comprador também podem fornecer profissão e nacionalidade. Cadastros antigos sem indicação de tipo exigem conferência manual.

Também dá para buscar pelo CPF (formatado, com "CPF" na frente, ou 11 dígitos que não pareçam celular). A busca por CPF olha só as fichas de cadastro, porque o CRM não guarda CPF.

Cadastro anterior: quando a ficha escolhida (por exemplo, um locador de temporada) tem CPF, RG, estado civil, endereço ou cônjuge, o painel mostra só a lista do que ela traz, nunca os valores. Esses dados entram na venda (dados.inicio versão 2) apenas se a equipe marcar que o cliente autorizou o reaproveitamento e o nome da venda for o mesmo do cadastro. O servidor refaz a busca pela referência, guarda origem e data da autorização, e o comprador vê os dados só depois de validar o código, com o aviso para conferir. Chave Pix, dados bancários e termos do cadastro de origem não passam. Escolaridade, naturalidade, nascimento, regime de bens, órgão emissor, renda e emprego continuam com o comprador.

A seleção marca a opção de preencher a ficha. Revise a identidade, o contato e a finalidade antes de emitir o convite. Se a opção estiver desmarcada, só os dados básicos da venda são guardados. Os complementos vão em dados.inicio somente após criação nova, se dados estiver vazio. Falha nessa etapa não duplica a venda. Convites anteriores sem essa marcação não recebem dados adicionais. Não há sincronização de volta nem cópia de documentos.

O atalho da Clicksign é manual. A equipe confere e pode copiar o contato, abre o site sem parâmetros, anexa o PDF aprovado e confirma os signatários e o envio lá. O app não gera envelopes nem verifica assinatura. Automação depende de credencial dedicada, documento final aprovado, prevenção de duplicidade e retorno de status.

## Recebimento em preparação

O [serviço de recebimento e sua proposta de banco](supabase/propostas/README.md) ficam isolados do convite público. A concorrência entre envio e eliminação foi testada em PostgreSQL local com o catálogo de arquivos simulado. Ainda falta a homologação com o armazenamento privado real.

## Envio da proposta do Areias do Sul

- **Dados principais:** o botão de enviar só aceita com unidade, dados do 1º proponente (nome, estado civil, nacionalidade, nascimento, RG, órgão emissor, CPF, profissão, renda, endereço com número, bairro, CEP e cidade, celular e e-mail) e ao menos uma condição de pagamento. Casado(a) ou em união estável também exige o regime. O 2º proponente (nome, nascimento, RG, órgão emissor, CPF, profissão, celular e e-mail) é obrigatório nesse caso ou quando alguém começa a preenchê-lo, porque ele também assina. A página avisa o que falta e o assistente abre com a lista; o servidor confere de novo (`lib/server/areias-obrigatorios.ts`, mesma lista do HTML).
- **Aviso à equipe:** com `COMPRA_AVISO_URL` (https) e `COMPRA_AVISO_TOKEN` na Vercel, cada ficha recebida dispara um POST com o cabeçalho `X-Compra-Aviso`. Vai só o resumo: primeiro nome, unidade, total, se tem 2º proponente e o link do painel. Falha no aviso não desfaz o recebimento. Modelo de workflow do n8n: `docs/n8n/aviso-ficha-recebida.json`, com WhatsApp para a Gisele (Evolution) e Telegram para o Robson (escolher as credenciais e preencher os campos COLOQUE_…; o número fica só no n8n, fora do repositório).
- **Íris:** `POST /api/iris` com `Authorization: Bearer COMPRA_IRIS_TOKEN` (32 caracteres ou mais). Ações: `empreendimentos`, `vendas` (unidades, situação do convite, pendências e total), `ficha`, `buscar_cadastro` (contato mascarado e o que o cadastro traz) `criar_convite` (exige `confirmadoPor`: `gisele` ou `robson`), `previa_assinatura` e `aprovar_assinatura` (também exige `confirmadoPor`). Fora `pdf_ficha`, nenhuma resposta traz CPF, RG, renda, endereço ou dados bancários; a ficha completa abre pelo link do painel, com login.
- **Completar ficha recebida:** `conferir_complemento` (não grava, mostra antes e depois) e, com o sim da Gisele ou do Robson, `completar_ficha`. Vale para a parte 03 (horário, meio de contato, correspondência), torre, gerente, corretor, local, data e dados das pessoas, enquanto a proposta não foi para assinatura. Na ficha enviada pelo cliente, só entra o que ele deixou em branco (e a equipe pode corrigir depois o que ela mesma preencheu, `dados.camposEquipe`) e os dados da imobiliária. Gravar exige a `versao` devolvida na conferência. Com `soEmBranco`, usa de um print só o que falta. Quem mudou, quando, quais campos e o valor anterior ficam em `dados.ajustes`.
- **Valores por partes:** com `manter`, `definir_valores` muda só as parcelas informadas (`remover` tira as indicadas); sem ele, troca tudo. A conferência devolve `mudancas` (antes e depois, com o que sai) e `versao`, exigida para gravar. Única, Móvel e Financiamento aceitam ficar sem data. O texto que não cabe no PDF é recusado já aqui.
- **Prévia da assinatura:** mostra valores, dados em branco e contatos repetidos; aprovar exige a `versao` da prévia, no painel e na Íris.
- **Rascunho do cliente:** a ficha em preenchimento fica no `sessionStorage` da aba (nunca no servidor) e some no envio ou ao fechar a aba.
- **Venda repetida:** `criar_convite` recusa se o mesmo WhatsApp já tem venda aberta no empreendimento (`novaVenda` força); `novo_link` gera outro link para a venda existente.
- **Ficha só pelo convite:** para o cliente, `/areias-do-sul.html` só abre com o convite validado, sempre em formato de formulário. Visualizar, imprimir e baixar o PDF só aparecem depois do envio confirmado, e um aviso fixo lembra que a ficha ainda não foi enviada. A ficha em branco (`#equipe`) pede o painel aberto e avisa que não grava no sistema. O bloqueio é da página: não impede print da tela.
- **PDF da ficha pela Íris:** `pdf_ficha` (exige `pedidoPor`: `gisele` ou `robson`) devolve o PDF completo, igual ao da assinatura. A Íris entrega só no Telegram privado de quem pediu, nunca em grupo ou WhatsApp, e não guarda o arquivo. Cada entrega fica no log com a venda e quem pediu.
- **Ficha preenchida fora do link:** quando o cliente manda a ficha em PDF, papel ou print, a Íris lê os dados e chama `conferir_ficha` (não grava: devolve o que falta, o que corrigir e um resumo mascarado) e, com o sim da Gisele ou do Robson, `registrar_ficha`. Só grava ficha completa e coerente, do Areias do Sul, numa venda que ainda aguarda a ficha e cujo cliente é o mesmo. Fica marcada como preenchida pela equipe (`dados.origemFicha`, `confirmacao: 'equipe'`); quem confirma os dados é o cliente, ao assinar. Não aciona o aviso de ficha recebida.
- **Conferência de coerência:** depois dos dados principais, a página e o servidor conferem regras objetivas (`lib/server/areias-conferencia.ts`, mesma lista do HTML): dígitos do CPF, CPF ou nome do 2º proponente iguais aos do 1º, idade mínima de 18 anos, CEP, celular, e-mail, renda em reais, regime marcado sem casamento, vencimentos antes da data da proposta ou fora de ordem. O servidor recusa com `dados_incoerentes` e a lista de pontos.
- **Revisão pelo assistente:** só para quem aceitou o modo conversa. Antes do envio, vai à IA um resumo sem documentos (estado civil, regime, idades, parcelas, datas, total e observações, sem nome, CPF, RG, renda, endereço ou contatos). Se ela apontar algo, o envio para e mostra os pontos; enviar de novo com a ficha igual segue, porque quem decide é o cliente. Falha da IA não impede o envio.

## Assinatura pelo ClickSign (Areias do Sul)

- **Quem aprova:** a Gisele, no painel (botão "Aprovar e enviar para assinatura", com prévia e segunda confirmação) ou pela Íris (`aprovar_assinatura` com `confirmadoPor`). Antes, o app confere de novo a ficha gravada; com pendência ou incoerência, não envia.
- **Quem assina:** o 1º proponente e, quando houver, o 2º proponente/cônjuge, com verificação e pedido de assinatura pelo WhatsApp.
- **PDF:** gerado no servidor a partir da ficha gravada (`lib/server/areias-pdf.ts`), igual ao da página. O cliente não consegue alterá-lo. `tests/areias-pdf.test.ts` confere que o modelo e as larguras são os mesmos do HTML.
- **Fluxo:** o app reserva a venda (status `em_analise`, `dados.assinatura` com uma tentativa nova) e chama `COMPRA_ASSINATURA_URL` (webhook do n8n, https) com o cabeçalho `X-Compra-Assinatura: COMPRA_ASSINATURA_TOKEN` (32+ caracteres). O n8n confirma o início em `POST /api/assinatura` (etapa `iniciada`) antes de criar o documento, avisa `documento`, `enviada` ou `falhou` e usa o mesmo cabeçalho. Retorno de tentativa antiga ou fora de ordem é recusado, então um envio repetido ou atrasado não cria dois documentos.
- **Falhas:** se o n8n recusar o pedido ou não confirmar o início em 10 minutos, nada foi criado e a Gisele pode aprovar de novo. A confirmação de início só vale uma vez. Se o envio parar depois de começar no ClickSign (mesmo sem a chave do documento, como numa resposta perdida), o painel pede para conferir lá e só libera um novo envio pelo botão "Conferi no ClickSign: liberar novo envio" (`liberar_assinatura`).
- **n8n:** modelo `docs/n8n/proposta-clicksign.json`, cópia do fluxo da exclusividade (ClickSign API v1, signatários com WhatsApp, `notify_by_whatsapp`) que reaproveita o subfluxo genérico "Vincular com reconciliação". Escolher a credencial do ClickSign (a mesma do fluxo da exclusividade) e uma credencial Header Auth `X-Compra-Assinatura` com o mesmo valor de `COMPRA_ASSINATURA_TOKEN`. Sem as duas variáveis, o botão avisa que o envio ainda não foi configurado e nada sai.
- **Resultado da assinatura:** o ClickSign avisa direto em `POST /api/clicksign` (webhook da conta, sem passar pelo n8n), conferido pelo cabeçalho `Content-Hmac` com `COMPRA_CLICKSIGN_HMAC` (o "HMAC SHA256 Secret" que o ClickSign gera ao cadastrar o webhook). Eventos: `auto_close`, `refusal`, `deadline`, `cancel` e `close`. Só `auto_close` marca a proposta como assinada, porque no fim do prazo o ClickSign também finaliza documento com assinatura faltando. Documento de outro sistema é ignorado com 200. Sem a variável, responde 503 e nada muda.
- **Avisos da assinatura:** assinada por todos, recusa, prazo, cancelamento, encerramento manual e falha no meio do envio vão para a Gisele e o Robson pelo mesmo webhook da ficha recebida (`tipo: 'assinatura'`). Atualizar o nó "Validar aviso" no n8n antes de publicar o app.
