# Recebimento privado em homologação

O serviço interno em `lib/server/recebimento.ts` ainda não possui rota HTTP. Nenhum SQL desta pasta roda no deploy. Os dois arquivos SQL têm finalidades opostas e não devem ser aplicados em sequência para implantação.

## Fluxo

1. O servidor valida a confirmação da revisão, campos permitidos, CPF, estado civil e checklist mínimo. Desconsidera dados residuais do cônjuge fora de casamento ou união estável. A triagem local e a do servidor não substituem inspeção de conteúdo.
2. A proposta `recebimento.sql` reserva uma única entrega por venda, com nomes aleatórios definidos pelo banco. Cada arquivo pode ter até 8 MiB. Os limites provisórios de homologação são seis arquivos por item, 36 no total e 48 MiB por entrega.
3. Só um resultado explícito de inspeção limpa para todos os arquivos permite gravá-los no bucket privado. O serviço nunca sobrescreve objetos. Na confirmação, o banco revalida o convite, presença, tamanho e MIME de cada objeto. Registra ficha, protocolo, documentos e mudança de status na mesma transação.
4. Se a confirmação falhar, a operação de cancelamento trava a mesma venda. Uma confirmação já efetivada retorna o recibo e preserva o lote. Somente a resposta de limpeza permite remover os arquivos da tentativa. A reserva permanece até o banco confirmar a ausência dos objetos.

## Recuperação de uma entrega pendente

Uma interrupção durante a gravação pode deixar uma reserva pendente e objetos parciais. Não apagar por idade. Suspender as gravações dessa venda, verificar se não há requisições em andamento e conferir o estado da reserva, o protocolo, bloqueios legais e os caminhos exatos do lote no armazenamento. Nunca registrar dados de clientes em logs. Se houver dúvida ou bloqueio, manter a reserva e encaminhar para análise. Quando a limpeza estiver autorizada e o servidor confirmar a fase de limpeza, remover somente os objetos do lote pela API do Storage e solicitar a liberação. Não alterar a coluna manualmente.

Para reverter apenas a proposta, interromper os envios e usar `desfazer_recebimento.sql` após conciliar todas as reservas. Mantém entregas confirmadas e recusa reservas ativas. As versões atualizadas de A, B0 e B interrompem a reversão geral enquanto a proposta estiver instalada.

## Antes da ativação

- Obter autorização para a migração e homologar em ambiente isolado com o armazenamento real, inclusive MIME, tamanho, falhas parciais, expiração, bloqueios legais e concorrência. Este ensaio usou um catálogo simulado.
- Implementar credencial restrita, homologação do [inspetor privado](../../inspecao/README.md) com antivírus real, limites de requisição, firewall, conciliação operacional e prazos de guarda aprovados. A proposta ainda usa a role de servidor atual.
- Implementar transporte compatível com o tamanho dos arquivos, validação do convite e limites por IP e convite antes de consumir o corpo. Não encaminhar o lote inteiro como JSON. Manter a leitura local separada da seleção explícita de anexos e informar finalidade e guarda antes da transferência.
- Definir campos e documentos obrigatórios por construtora. Validar revisão e comprovante de entrega com dados fictícios antes de expor ao cliente.
