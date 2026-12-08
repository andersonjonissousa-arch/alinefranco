# Gestão da Psicologia

Sistema web em Google Apps Script para o serviço de psicologia hospitalar: cadastro de pacientes,
admissões da entrada no hospital ao desfecho, indicador do 1º atendimento, atendimentos com prazo de
retorno em dias úteis, registro de reuniões e atividades gerenciais, e o compilado mensal e anual
gerado automaticamente. Base de dados nova, começando do zero.

## O que tem

| Parte | Situação |
| --- | --- |
| Banco de dados (abas, setores, unidades, listas, justificativas, desfechos, feriados, parâmetros) | pronto |
| Acesso por e-mail Google, perfis coordenação e profissional | pronto |
| Pacientes: busca por prontuário ou nome, cadastro, alerta de duplicado | pronto |
| Admissões: identificação de cada entrada no hospital e histórico de internações | pronto |
| Indicador do 1º atendimento em até 3 dias úteis da admissão (configurável) | pronto |
| Atendimentos ao paciente ou à família (com quantas pessoas), profissional do login, prazo de retorno | pronto |
| Retomada do acompanhamento na mesma admissão após desfecho psicológico | pronto |
| Atividades assistenciais | pronto |
| Registro do dia: atividades de equipe por unidade (reuniões, grupos, ação de humanização) e atividades gerenciais | pronto |
| Início: indicadores do dia e lista "Para atender hoje" | pronto |
| Gestão: pacientes por setor e unidade, interconsultas e os três prazos de cada paciente | pronto |
| Compilado mensal por unidade e anual por mês, por grupo de profissionais, com exportação e impressão | pronto |
| Cadastros da coordenação | pronto |

## Fluxo de uso

1. **Pacientes:** cadastre nome e prontuário uma única vez. O cadastro pode ser reutilizado em novas internações.
2. **Admissões > Nova admissão:** selecione o paciente e registre a data de entrada, unidade e observações da entrada. Ao salvar, a internação recebe seu próprio ID. Essa tela também permite corrigir os dados da entrada e consultar internações anteriores.
3. **Atendimentos:** encontre as internações ativas por paciente, setor ou unidade, incluindo quem aguarda o primeiro atendimento. A marca **Admitido hoje** se refere à data da entrada no hospital, não ao dia em que o registro foi digitado.
4. Na internação escolhida, registre o **1º atendimento (avaliação)** com a descrição da demanda e a justificativa, depois os atendimentos seguintes (sempre com a justificativa) e as atividades assistenciais. Cada registro continua ligado ao mesmo ID da admissão.
5. Registre o **Desfecho da admissão** na tela Atendimentos. Alta hospitalar, óbito e transferência encerram a internação. Um desfecho psicológico permite retomar o acompanhamento na mesma admissão quando o paciente permanece internado.
6. Se o paciente voltar ao hospital depois de uma saída, abra uma **nova admissão**. Os atendimentos e desfechos anteriores continuam no histórico da internação original, acessível em Admissões.

Início e Gestão abrem diretamente a tela Atendimentos ao selecionar um paciente. Atividades de equipe e atividades gerenciais continuam em Registro do dia. Ao acessar o sistema atualizado, a aba INTERCONSULTAS é criada automaticamente. Solicitações antigas são incorporadas uma única vez, sem apagar as colunas ou registros existentes.

## Regras principais

- **Admissão = cada entrada do paciente no hospital.** Uma nova admissão só é aberta depois que a anterior
  foi encerrada por um desfecho de saída do hospital.
- **Desfechos** (configuráveis): ALTA, ÓBITO, TRANSFERÊNCIA, EVASÃO HOSPITALAR e ALTA A PEDIDO encerram a admissão. SEM CONDIÇÕES
  CLÍNICAS E/OU SOCIAIS, ALTA PSICOLÓGICA e RECUSA encerram só o acompanhamento: se o paciente segue
  internado, o acompanhamento é retomado na mesma admissão e os prazos recomeçam na data da retomada.
- **1º atendimento (avaliação):** tem que acontecer em até 3 dias úteis da data de admissão no hospital
  (parâmetro editável). Resultado: no prazo, fora do prazo, em andamento ou não se aplica — quando o
  paciente teve desfecho dentro do prazo sem ter sido atendido, a admissão fica fora do indicador.
- **Prazo de retorno:** cada justificativa de acompanhamento tem um prazo em dias úteis (pela prioridade). Depois de cada
  atendimento que conta, o próximo tem que acontecer dentro desse prazo. Sábado, domingo e os feriados
  cadastrados não contam. Sem prazo quando a justificativa não tem prazo preenchido ("SEM DEMANDA PARA
  ACOMPANHAMENTO" ou "SEM CONDIÇÕES CLÍNICAS / SOCIAIS"). Registros antigos com necessidade de acompanhamento
  "NÃO" ou "N / A" continuam sem prazo.
- **Atendimento a:** paciente, família ou paciente e família. Informa quantos familiares foram atendidos de
  uma vez; cada pessoa conta 1 na produção (paciente e família = 1 + nº de familiares). Todo atendimento conta
  para os prazos (1º atendimento, retornos e resposta à interconsulta), inclusive o feito só à família (v27).
- **Matriz de atendimento (solicitação):** cada motivo da solicitação tem uma prioridade (ALTA 1 dia útil,
  MODERADA 2, BAIXA 3). Cada solicitação é registrada em **Atendimentos > Interconsultas > Nova interconsulta**, a qualquer momento da internação. A resposta vinculada deve acontecer dentro
  desse prazo, em **dias úteis** (veja "Dias úteis das interconsultas" abaixo). Vale para os
  tipos de solicitação marcados em Parâmetros (de início, só EQUIPE). Qualquer atendimento responde à
  solicitação: ao paciente, à família ou aos dois (v27). Motivo sem prioridade
  (TRIAGEM PSICOLÓGICA, REABILITA SEPSE) fica sem prazo até a coordenação definir.
- **Matriz de seguimento:** cada justificativa tem uma prioridade de seguimento, e o prazo de retorno é o
  da prioridade: ALTA 2 dias úteis (3x por semana), MODERADA 3 (2x por semana), BAIXA 5 (1x por semana),
  MONITORAMENTO 10 (1x a cada 15 dias). Prazos, prioridades e ligações são editáveis em Cadastros.
- **Profissional:** o atendimento já vem com quem está logado; dá para escolher outra pessoa.
- **Categoria:** profissional da empresa, residente ou estagiário. A categoria e a unidade ficam
  gravadas em cada atendimento, atividade e reunião.

## Gestão

Menu **Gestão**, com três abas (todas com filtro de setor, unidade e paciente):

- **Painel de prazos** (abre primeiro): tudo o que tem prazo correndo, uma linha por prazo, com paciente,
  unidade, tipo (interconsulta ou retorno), prioridade, prazo (só a data) e situação.
  - **Sem o prazo do 1º atendimento** (pedido da coordenação): com interconsulta aberta, aparece o prazo dela;
    depois do 1º atendimento, o do retorno; sem pedido nem atendimento, só "aguardando 1º atendimento", sem prazo e
    sem atrasado. O mesmo vale para o Início e as listas. O prazo de dias úteis da admissão continua no compilado e
    na tela Indicadores.
  - **Cores:** prioridade alta vermelha, moderada laranja, baixa e monitoramento cinza; situação atrasada
    vermelha, vence hoje laranja, vence amanhã amarela e no prazo verde (no selo e na borda da linha).
  - **Ordem:** atrasados, vence hoje, vence amanhã e no prazo; em cada grupo, alta antes de moderada e baixa,
    e depois o prazo mais próximo. O 1º atendimento não tem prioridade e vem depois.
  - **Filtros:** paciente, setor, unidade, prioridade (inclusive "sem prioridade") e situação, na própria
    tela. Os totais por situação também filtram ao clicar. No Início, "Com prazo atrasado", "Vencem hoje" e
    "Vencem amanhã" abrem o painel já filtrado.
  - Um paciente com mais de um prazo aparece em mais de uma linha (por exemplo, uma interconsulta e o
    retorno). Clicar na linha abre a internação; o link "histórico" abre o histórico do paciente.
  - No celular, cada prazo vira um cartão.

- **Pacientes por unidade:** os pacientes internados em acompanhamento, sem desfecho, agrupados por
  setor e unidade. Mostra a situação (aguardando 1º atendimento ou em acompanhamento), a justificativa
  com a prioridade e a frequência da matriz, o último atendimento e o próximo prazo. Dá para incluir
  quem teve desfecho psicológico e segue internado, e mostrar só os atrasados ou só quem tem prazo.
- **Interconsultas:** cada linha representa uma solicitação, com data, motivo, destinatário, prioridade, prazo e resposta próprios. A gestão inclui solicitações com e sem prazo (os tipos com prazo incluem, de início,
  tipo EQUIPE). Aguardando resposta (com os dias úteis que faltam ou o atraso) e respondidas no
  período escolhido (no prazo ou fora, com o tempo de resposta), com totais e % no prazo.

A tela **Início** mostra os totais (em acompanhamento, interconsultas
pendentes, atrasados, vencem hoje, vencem amanhã), que levam à aba certa da Gestão (os de prazo abrem o
painel de prazos já filtrado), e a lista do que vence hoje ou amanhã ou está atrasado.

## Compilado

- **Mensal, por unidade** ou **anual, por mês** (com filtro de setor ou unidade).
- **Profissionais:** todos, só da empresa, só residentes ou só estagiários. Atendimentos, retornos,
  atividades, reuniões e atividades gerenciais seguem esse filtro. Admissões, 1º atendimento e
  desfechos são do serviço todo (a admissão não pertence a uma categoria).
- **Seções:** atendimentos (pacientes, familiares atendidos, total de pessoas); admissões e suas
  distribuições (tipo, motivo e prioridade da solicitação, para quem, descrição da demanda, prioridade
  do seguimento); 1º atendimento no prazo (com % e média de dias);
  resposta à solicitação no prazo (com % geral e por prioridade e média de dias úteis); retornos no prazo
  da justificativa; desfechos; atividades assistenciais; atividades de equipe; atividades gerenciais.
- **Atendimentos por tipo da solicitação:** cada atendimento registrado conta 1, por tipo (interconsulta, equipe, busca ativa, espontânea, seguimento psicológico), pela data e unidade do atendimento e com o filtro de profissionais. A seção **Tipo de solicitação** continua contando as interconsultas registradas.
- **Datas usadas:** atendimentos, atividades e reuniões pela data do registro; admissões e 1º
  atendimento pela data de admissão; desfechos pela data do desfecho; descrição da demanda pela data e
  unidade de cada registro (1º atendimento ou mudança da demanda).
- **Desfechos** vêm do histórico (`DESFECHOS_REGISTRADOS`): cada desfecho registrado conta, inclusive o
  que foi seguido de retomada. Um paciente com alta psicológica, retomada e depois alta conta duas vezes.
  Corrigir o desfecho (tipo ou data) corrige o registro; apagar o desfecho remove o registro.
- **Exportar para Google Planilhas** cria uma planilha nova no Drive de quem exportou. **Imprimir**
  usa o layout de impressão da própria tela.

## Estrutura

```
src/
  appsscript.json   manifesto do Apps Script
  Config.js         tabelas do banco e valores iniciais (setores, unidades, listas, feriados)
  Regras.js         regras puras: datas, dias úteis, prazos, validações, busca (testadas no Node)
  Indicadores.js    cálculo do compilado (puro, testado no Node)
  PainelIndicadores.js indicadores assistenciais: primeiro atendimento, interconsultas e retornos
  Transferencias.js localização atual e histórico de transferências internas
  Demanda.js        descrição da demanda ao longo da internação: editar, a demanda mudou e na transferência
  Db.js             leitura e gravação das abas como tabelas
  Setup.js          função "configurar": cria e semeia o banco
  Main.js           doGet, controle de acesso, tratamento de erros
  Api.js            funções da tela: início, pacientes e cadastros
  Admissoes.js      admissões, atendimentos, atividades, retomada e recálculo dos prazos
  Compilado.js      compilado, exportação, reuniões e atividades gerenciais
  Interconsultas.js solicitações independentes, migração do legado e vínculo com respostas
  Gestao.js         telas de gestão: pacientes por unidade, interconsultas e prazos
  Historico.js      histórico completo do paciente: todas as internações numa linha do tempo
  RegistroAlteracoes.js consulta do registro de alterações (aba AUDITORIA), só para a coordenação
  Limpeza.js        limparDadosDeTeste: apaga os registros de teste e mantém a configuração
  Autoteste.js      testarSistema: teste do fluxo inteiro no Google de verdade
  Desempenho.js     medirDesempenho: tempo de cada ação, antes e depois da leitura pela API
  ui/               tela (HTML, CSS e JavaScript, sem bibliotecas externas)
dist/               o mesmo código em 4 arquivos, para instalar copiando e colando (npm run empacotar)
tests/              testes com Node, com os serviços do Google simulados
```

A **observação** do registro de atendimento é obrigatória (na tela e no servidor).

## Desfazer um desfecho lançado por engano

Na tela da internação (Atendimentos), o cartão **Desfecho da admissão** abre sozinho quando há desfecho e traz o botão
**Desfazer este desfecho**. Ele tira o lançamento do histórico e a internação volta ao acompanhamento, com os
atendimentos e demais registros intactos. Quem lançou o desfecho ou a coordenação pode desfazer; fica no registro de
alterações. Se o paciente já tem outra internação aberta, a antiga não reabre. Para achar uma internação encerrada,
use Pacientes > histórico > "Abrir esta internação", ou o filtro "Todos" em Atendimentos. Ao registrar um desfecho, a tela
pergunta com o nome e o prontuário do paciente, para evitar trocar com um homônimo.

## Corrigir a data de um atendimento ou da retomada

A coordenação vê **corrigir data** ao lado de cada atendimento (data e hora) e de "Acompanhamento retomado em", na tela
da internação, sem precisar excluir e lançar de novo. O atendimento continua no mesmo ciclo (antes ou depois da retomada),
não fica antes da admissão, no futuro, depois do desfecho, nem antes da interconsulta que responde. A retomada não fica
antes do desfecho anterior nem depois do primeiro atendimento após ela; a nota nas observações acompanha a data nova.
Prazos, resposta da interconsulta e descrição da demanda do 1º atendimento são recalculados, e a correção fica no
registro de alterações. A data da retomada começa vazia no formulário, para não ficar a de hoje sem querer.

## Registro de alterações

Tudo o que é incluído, alterado ou excluído pelo sistema fica registrado na aba **AUDITORIA**, gravada junto com
a própria operação: se a gravação falhar, não fica registro, e se ficar registro, a gravação aconteceu.
- **Inclusão:** os dados do novo registro.
- **Alteração:** só os campos que mudaram, com o valor de antes e o de depois.
- **Exclusão:** o registro inteiro, para dar para recuperar.
- **Limpeza dos dados de teste:** quantas linhas saíram de cada aba e o link da cópia de segurança.

Cada linha tem a data e a hora (com segundos), o e-mail de quem fez, a tabela, o registro e, quando houver, a
internação e o paciente. Os recálculos automáticos de prazo e os cadastros iniciais do `configurar` não entram.
A coordenação consulta em **Cadastros > Histórico de alterações**, com filtro de período, pessoa, tipo, ação e
paciente. A aba é criada sozinha na primeira gravação e não é lida pelas telas do dia a dia, para não pesar.
A limpeza dos dados de teste não apaga esse registro.

Ao cadastrar um paciente, a tela mostra uma confirmação que fica visível ("✓ Paciente cadastrado", com nome,
prontuário e hora) e a lista já aparece filtrada nele. Mensagens de erro ficam na tela até a pessoa clicar.

## Internet ruim ou caindo

O sistema é uma página do Google e precisa de internet para abrir. Com a página já aberta, o **registro de
atendimento**, o **cadastro de paciente novo**, a **nova interconsulta** e a **nova admissão** não se perdem:
- **Rascunho:** o que é digitado fica guardado neste computador e volta se a página for atualizada ou fechada
  ("Rascunho recuperado"). Vale por 24 horas, só para a mesma conta, e some quando o registro é gravado.
- **Fila de envio:** se a internet cair ao clicar em Registrar ou Cadastrar, o registro fica guardado, o formulário
  volta vazio (para ninguém registrar de novo) e uma faixa amarela no topo avisa. Ele é enviado sozinho quando a conexão volta (ou no botão "Enviar agora"), inclusive depois de
  atualizar a página, no mesmo computador e navegador. Cada envio leva uma identificação: se chegar duas vezes,
  o servidor grava uma vez só.
- **Nova admissão sem internet:** a busca de pacientes já cadastrados precisa de internet; sem ela, a tela avisa e
  oferece cadastrar paciente novo. Esse cadastro vai para a fila e o paciente já fica escolhido; a admissão entra
  na fila logo depois dele e as duas são enviadas nessa ordem. O rascunho da admissão guarda também o paciente
  escolhido.
- Alterar um cadastro ou uma admissão que já existem continua precisando de internet na hora.
- Se o servidor recusar (um campo faltando, por exemplo), a faixa mostra o motivo; é só registrar de novo.
- Os dados guardados ficam só no navegador daquele computador, separados por conta. Em computador compartilhado,
  não limpe os dados do navegador enquanto a faixa amarela estiver aparecendo.

## Problemas de acesso

- **"Você não tem permissão para chamar SpreadsheetApp.openById"**: a conta abriu o sistema sem dar todas as
  permissões na tela de consentimento do Google (ela deixa desmarcar opções). O sistema agora mostra uma página
  com o botão **Autorizar o acesso**. Se a mensagem continuar: em myaccount.google.com/connections, remova a
  conexão com "Gestão da Psicologia", abra o link de novo e marque todas as opções ("Selecionar tudo").
- **"The caller does not have permission"** ao gravar: a planilha do banco está compartilhada com a pessoa só
  como leitora ou comentarista. Compartilhe como **Editor**. O sistema mostra essa orientação com o e-mail da conta.
- Como o sistema roda com a conta de quem acessa, cada pessoa também precisa estar cadastrada em
  **Cadastros > Profissionais** (ativa) e ter acesso de edição à planilha do banco.

## Limpeza dos dados de teste

Antes de começar a usar com dados reais, rode **`limparDadosDeTeste`** no editor do Apps Script, com a conta da coordenação.
Ela apaga pacientes, admissões, transferências, interconsultas, descrições da demanda, atendimentos, atividades,
desfechos registrados, reuniões e atividades gerenciais. Mantém a configuração: setores, unidades, profissionais,
listas, prioridades, motivos, justificativas, feriados, cadastro de desfechos e parâmetros. Antes de apagar, faz uma
cópia da planilha inteira no Drive de quem rodou; o registro de execução mostra o link da cópia e quantas linhas saíram
de cada aba.

## Formato das colunas da planilha

O `configurar` aplica o formato de texto às colunas do banco, para a planilha não converter ids, prontuários e datas
sozinha, **menos** às colunas de número (`quantidade`, `ordem`, `dias_ate_primeiro_atendimento` e `horas_resposta`, em
`COLUNAS_NUMERICAS`, em `src/Config.js`): nelas ele não toca no formato que a planilha já tem. Quem soma ou analisa os
dados pode deixar essas colunas como número sem medo de uma atualização transformá-las em texto. Se uma coluna nova for
numérica, é só incluí-la nessa lista.

## Banco de dados

Uma planilha Google, uma aba por tabela, primeira linha com o nome das colunas. Tudo é gravado como
texto (datas em `AAAA-MM-DD`). As colunas de cada tabela estão em `src/Config.js` (`TABELAS`).
Não mude a ordem das colunas direto na planilha.

## Instalação

Use a conta Google da coordenação ou do serviço, não uma conta pessoal do desenvolvedor: a planilha
com os dados dos pacientes fica no Drive dessa conta.

### Copiando e colando (sem instalar nada)

1. Em script.google.com, crie um **Novo projeto** e dê o nome "Gestão da Psicologia".
2. Em **Configurações do projeto** (engrenagem), marque **Mostrar o arquivo de manifesto
   "appsscript.json" no editor**. Abra `appsscript.json` e cole o conteúdo de `dist/appsscript.json`.
3. Abra o arquivo `Código.gs`, apague o que tem e cole o conteúdo de `dist/Codigo.gs`.
4. Crie três arquivos HTML (botão **+** > HTML) com estes nomes exatos, sem ".html":
   `ui/Index`, `ui/Estilo` e `ui/App`. Cole em cada um o conteúdo do arquivo de mesmo nome em `dist/ui/`.
5. Salve. Na barra de cima, escolha a função `configurar` e clique em **Executar**. Autorize o acesso.
   Ela cria a planilha "Gestão da Psicologia — Banco de dados" e cadastra quem rodou como coordenação.
6. Siga os passos de "Depois de instalar".

### Publicação automática pelo GitHub (já configurada)

O arquivo `.clasp.json` liga este repositório ao projeto do Apps Script (ID do script). A automação
`.github/workflows/publicar-apps-script.yml` roda os testes a cada atualização em `src/` e, se
passarem, envia o código ao Apps Script (`clasp push`). Para funcionar:

1. Ativar a API do Apps Script em script.google.com/home/usersettings, na conta que vai publicar.
2. Essa conta precisa ser dona ou editora do projeto do Apps Script.
3. Rodar `clasp login` no computador e guardar o conteúdo de `~/.clasprc.json` no GitHub em
   **Settings > Secrets and variables > Actions** com o nome `CLASPRC_JSON`.
4. Depois da primeira implantação do app da Web, colocar o ID da implantação em `DEPLOYMENT_ID`
   no arquivo da automação: a cada atualização, a mesma implantação (mesmo link) recebe a versão nova.

Também dá para rodar manualmente em **Actions > Publicar no Apps Script > Run workflow**.

### Pelo clasp (linha de comando)

1. `npm install -g @google/clasp` e `clasp login`.
2. O `.clasp.json` já aponta para o projeto. Para outro projeto, troque o `scriptId`.
3. `clasp push --force` e, no editor, rode a função `configurar`.

### Depois de instalar

1. **Implantar > Nova implantação > App da Web**: executar como **usuário que acessa o app**, acesso
   para **qualquer pessoa com conta Google**. O link gerado é o endereço do sistema.
2. Compartilhe a planilha do banco como **editor** com a equipe (o app grava com a conta de quem usa).
3. No sistema, em **Cadastros**: inclua cada profissional com o e-mail Google dela; confira as
   prioridades e prazos, os motivos da solicitação e as justificativas (já vêm com as matrizes do HGWA),
   os desfechos, os parâmetros e os feriados (vêm só os nacionais de 2026 e 2027).

### Atualizar para uma versão nova

Cole de novo os arquivos de `dist/` (ou `clasp push`) e, em **Implantar > Gerenciar implantações**,
edite a implantação e escolha **Nova versão**. Rode `configurar` de novo: ela só acrescenta o que
falta e não apaga dados.

## Autoteste no Google

No editor do Apps Script, escolha a função `testarSistema` e clique em **Executar**. Ela cria uma
planilha de teste (não mexe no banco real), passa pelo fluxo inteiro (configuração, paciente, admissão
com solicitação, telas de gestão, atendimentos, desfechos, retomada, registro do dia, compilado,
exportação e tela) e
mostra no **registro de execução** o que passou e o que falhou. No fim, apague do Drive as duas
planilhas de teste listadas no registro.

## Desempenho

Cada consulta ao Google tem um custo fixo de tempo, então o sistema conversa com o banco pela API do
Google Planilhas (serviço avançado "Sheets", ligado no `appsscript.json`):

- **Leitura:** todas as abas numa consulta só, uma vez por execução.
- **Gravação:** cada operação (registrar atendimento, salvar admissão...) roda inteira com uma trava
  só. A linha nova vai numa chamada, e as linhas alteradas (inclusive os prazos recalculados) vão
  juntas numa chamada no fim. O que foi gravado já fica na memória, sem ler a planilha de novo.
- **Abertura:** os dados da primeira tela (usuário, cadastros e o painel do Início) já vão dentro da
  página gerada pelo `doGet`, e o navegador não precisa pedir nada ao abrir.
- **Filtros na tela:** Atendimentos, Gestão (pacientes por unidade, interconsultas e prazos) e
  Admissões buscam a lista uma vez. Setor, unidade, busca por nome ou prontuário, pendência,
  período e prioridade filtram na própria tela, na hora. Só vão ao servidor os filtros que mudam o
  conjunto de dados: situação do acompanhamento (ativos, inativos, todos), "incluir quem teve desfecho
  psicológico" e admissões abertas ou encerradas. Se a lista de admissões vier cortada no limite de
  300, a filtragem volta a ser no servidor.
- Se a operação falhar no meio, as linhas alteradas nela não são gravadas.
- Se a API não responder, o sistema volta a ler e gravar aba por aba, mais devagar.

Para medir na conta do Google, rode `medirDesempenho` no editor do Apps Script. Ela mostra no registro
de execução o tempo de cada ação lendo e gravando aba por aba (como era antes) e pela API (como é agora). As
leituras usam o banco real sem alterar nada; as gravações usam uma planilha de teste, que pode ser
apagada do Drive depois.

## Testes

```
npm test
```

Roda as regras, o compilado e o servidor (configuração, banco, admissões, atendimentos, prazos,
gestão, exportação e registro do dia) com os serviços do Google simulados em memória.

### Solicitações independentes por internação

- A admissão guarda os dados da entrada. Interconsultas são registros separados vinculados ao ID da internação; uma nova solicitação não sobrescreve a anterior.
- Em Atendimentos, abra **Nova interconsulta**, informe data/hora, motivo e destinatário; a solicitação é sempre da equipe. A prioridade e o prazo vigentes ficam registrados nessa solicitação; mudanças posteriores na matriz valem para as próximas solicitações.
- Ao registrar um atendimento, selecione **Tipo da solicitação** (interconsulta, equipe, busca ativa, espontânea ou seguimento psicológico); para interconsulta, informe a solicitação respondida. **Equipe** é o pedido da equipe sem interconsulta registrada: não responde a uma solicitação nem tem prazo de interconsulta, só o prazo do seguimento. Atendimentos de rotina não encerram solicitações automaticamente. Também é possível vincular um atendimento já registrado; o servidor valida a internação, o horário e o público atendido. Um atendimento pode ser vinculado explicitamente a mais de uma solicitação, se respondeu a ambas.
- Alta psicológica não impede novas solicitações enquanto o paciente segue internado. Use **Retomar acompanhamento** para voltar a registrar atendimentos. A saída hospitalar impede novas solicitações nessa internação.
- Gestão conta solicitações pendentes, inclusive várias do mesmo paciente; o resumo de prazos mostra a mais urgente. O compilado conta cada solicitação no mês em que foi feita, independentemente do mês de admissão.
- A migração preserva a associação automática das solicitações antigas ao primeiro atendimento elegível. Nas novas, o vínculo é explícito. Excluir um atendimento vinculado deixa a solicitação novamente sem resposta.

Clicar num paciente da lista abre o cadastro dele para **alteração**, num cartão amarelo com "Alterando o cadastro
de …" e o botão **+ Novo paciente** para voltar ao cadastro de outra pessoa. Ao trocar o nome ou o prontuário, a tela
pede confirmação, porque as internações, atendimentos e interconsultas do cadastro passam a aparecer com os dados
novos. O servidor recusa trocar o nome **e** o prontuário de quem já tem internação: na prática, seria trocar de pessoa.

Um paciente cadastrado por engano pode ser excluído pela coordenação: em **Pacientes**, clique no paciente e em **Excluir paciente**. Internações dele sem nenhum registro (só a entrada) saem junto. Se alguma internação tiver atendimento, interconsulta, transferência, atividade, desfecho ou descrição da demanda, o sistema recusa e diz quantos de cada há; exclua esses registros na tela da internação antes, ou corrija o cadastro. Tudo fica no registro de alterações.

O cadastro do paciente inclui **sexo** (feminino, masculino, intersexo ou não informado) e **data de nascimento**, tanto na tela Pacientes quanto no cadastro durante a admissão. São campos opcionais para permitir completar os cadastros existentes. O servidor rejeita datas inválidas ou futuras; a atualização acrescenta as colunas ao final da aba PACIENTES, preservando IDs e dados anteriores.

Na tela **Atendimentos**, o filtro **Situação do acompanhamento** oferece Ativos (sem desfecho vigente), Inativos (qualquer desfecho vigente, inclusive saída hospitalar) e Todos. Retomar o acompanhamento torna a admissão ativa novamente. Cada novo atendimento exige o tipo da solicitação e o mostra no histórico; registros antigos sem essa informação ficam como Não informado. Vincular um atendimento existente como resposta a uma interconsulta classifica esse atendimento como Interconsulta.

Cada interconsulta possui o botão **Excluir interconsulta**, disponível para quem a cadastrou e para a coordenação. Após confirmação, a solicitação deixa de aparecer na tela, nos prazos e nos indicadores. Atendimentos vinculados e dados da admissão são preservados. O banco mantém uma marca de exclusão com autor e data para evitar que a migração recrie solicitações antigas excluídas.

### Tela Indicadores

A seção **Indicadores** é independente do Compilado. Possui filtros de mês, setor, unidade e paciente, três cartões de percentual, barras de distribuição e consulta dos casos com acesso à internação.

- **Primeiro atendimento:** admissões do mês, considerando somente entradas a partir de **03/11/2026**, início oficial combinado para o indicador. O prazo usa o parâmetro de dias úteis e os feriados. Entradas anteriores aparecem separadas, fora do percentual.
- **Interconsultas:** cada solicitação feita no mês conta separadamente, com o próprio prazo em dias úteis e resposta vinculada; há detalhamento por prioridade. Solicitações excluídas não entram.
- **Acompanhamento:** cada intervalo de retorno cujo prazo vence no mês conta uma vez. A justificativa do contato anterior determina o prazo e o grupo histórico; a justificativa vigente define a próxima pendência aberta. Contatos no mesmo dia não multiplicam a obrigação. Todo atendimento responde ao prazo, inclusive o feito só à família (v27). Desfechos interrompem as obrigações; retomadas iniciam um novo ciclo.

O percentual é **no prazo / (no prazo + fora do prazo)**. Prazos já vencidos sem atendimento entram como fora do prazo e são destacados separadamente. Casos ainda dentro do prazo, sem prazo definido, não aplicáveis, com dados pendentes ou anteriores ao início oficial ficam fora do denominador. Sem casos avaliáveis, a tela mostra **—**, em vez de 0%. O agrupamento usa todos os casos; a lista de pacientes mostra até 300 por indicador e orienta usar os filtros quando esse limite é alcançado.

### Localização atual e transferências internas

Na tela **Atendimentos**, abra o paciente e a seção **Localização atual e transferências internas**. Selecione setor e unidade de destino, informe data e hora e clique em **Alterar setor/unidade atual**. A movimentação permanece na mesma internação, preservando unidade/data da admissão, histórico clínico e prazos. Acompanhamentos encerrados por desfecho psicológico ainda podem ser movimentados enquanto o paciente segue internado; após a saída hospitalar, a localização fica disponível para consulta.

A lista de Atendimentos, Gestão e seus filtros usam a localização atual. O formulário de atendimento já sugere essa unidade; ao alterar a data/hora do contato, sugere a unidade conhecida naquele momento, permitindo selecionar onde o atendimento efetivamente ocorreu. Cada atendimento mantém sua própria unidade no histórico e no compilado. Atividades, solicitações e novos desfechos usam a localização correspondente à data do evento. As admissões continuam agrupadas pela unidade de entrada.

As transferências ficam na aba **TRANSFERENCIAS**, criada automaticamente no primeiro acesso. Cadastros existentes sem movimentações continuam com a unidade da admissão como localização atual. Transferências não alteram a unidade dos registros anteriores e não são herdadas por uma nova admissão do mesmo paciente.

### Dias úteis das interconsultas

Desde a v27 o prazo da interconsulta é de **1, 2 ou 3 dias úteis** (ALTA, MODERADA e BAIXA), sem hora. O dia da solicitação não conta: o prazo começa no dia útil seguinte e vale **até o fim do dia** do vencimento. Sábados, domingos e feriados cadastrados não contam; uma solicitação feita no fim de semana começa a contar na segunda-feira. Exemplo: sexta-feira + 1 dia útil vence na segunda-feira, ou na terça-feira se a segunda for feriado. A hora da solicitação e a do atendimento continuam registradas, mas não mudam o prazo.

Bancos anteriores à v27 guardavam os prazos em horas (24, 48 e 72). Ao rodar **configurar**, eles viram 1, 2 e 3 dias úteis uma única vez (o parâmetro `PRAZO_SOLICITACAO_EM_DIAS` marca que a conversão já foi feita). Solicitações gravadas antes continuam com o prazo delas, convertido da mesma forma (24h = 1 dia útil).

As datas de vencimento são recalculadas ao consultar os registros. Os dias que faltam, o tempo até a resposta, o percentual de pontualidade e a média de resposta no compilado usam o mesmo calendário.

### Histórico completo do paciente

O botão **Histórico completo do paciente** fica na tela da internação (Atendimentos), nos dados da entrada (Admissões) e no cadastro do paciente (Pacientes). Na lista de Atendimentos, o link **histórico** ao lado do prontuário abre o histórico sem abrir a internação. A tela só consulta, não altera nada.

Mostra todas as internações do paciente, da mais recente para a mais antiga. Cada uma traz a descrição da demanda e a justificativa atuais, o 1º atendimento e o desfecho, e uma linha do tempo, também da mais recente para a mais antiga, com:

- entrada no hospital;
- solicitações (interconsultas), com motivo, prioridade, data e hora, para quem, prazo e se foram respondidas no prazo;
- atendimentos, com data, hora, quem atendeu, a quem (paciente, família ou os dois), tipo, justificativa e o resultado do prazo;
- descrição da demanda: a do 1º atendimento e cada mudança, com a anterior;
- mudanças de justificativa (a justificativa de cada atendimento comparada à do atendimento anterior);
- mudanças de unidade (transferências internas);
- atividades assistenciais;
- desfechos e retomadas do acompanhamento.

O filtro **Mostrar** separa cada tipo na própria tela. **Abrir esta internação** leva à tela de atendimentos para registrar ou corrigir. A linha do tempo mostra a descrição da demanda do 1º atendimento e cada mudança; uma correção feita com "Editar" substitui o valor, sem guardar a versão anterior.

### Descrição da demanda

A descrição da demanda é obrigatória em **Registrar 1º atendimento (avaliação)** e fica registrada com a data, a hora e a unidade desse atendimento. Depois do 1º atendimento, a tela da internação mostra a descrição atual com dois botões:

- **Editar** (erro de preenchimento): substitui a descrição atual. Não cria registro novo nem muda a data ou a unidade.
- **A demanda mudou**: registra a nova descrição com data, hora e a unidade daquele momento, sem apagar a anterior. A nova não pode ser igual à atual nem anterior a ela. Em internação encerrada, só "Editar".

Na **transferência** de setor ou unidade, a tela pergunta se a demanda continua a mesma ou mudou. Se mudou, a nova descrição é registrada ali, na data da transferência e na unidade de destino. Se continua, nada é registrado.

Quando há mais de uma descrição, o cartão lista todas, com data, unidade, como foi registrada e por quem. Uma mudança registrada por engano pode ser excluída por quem a registrou ou pela coordenação; a descrição anterior volta a ser a atual. A descrição do 1º atendimento acompanha o atendimento: se ele for excluído, passa para o novo 1º atendimento, ou deixa de contar se não houver outro.

**No compilado**, cada descrição conta **no mês e na unidade em que foi registrada**. Uma transferência em que a demanda continua a mesma não conta de novo. As internações registradas antes desta versão, que só têm a descrição na admissão, contam essa descrição na data do 1º atendimento.

Os registros ficam na aba **DESCRICOES_DEMANDA**, criada automaticamente no primeiro acesso. A admissão continua guardando a descrição atual em `descricao_demanda`.

### Justificativa no registro do atendimento

Desde a v27 não há mais a seção **Dados do acompanhamento**. A **descrição da demanda** é informada em **Registrar 1º atendimento (avaliação)**. A **justificativa** é escolhida em todo atendimento (obrigatória na tela); quando não houver seguimento, escolhe-se **SEM DEMANDA PARA ACOMPANHAMENTO** e registra-se o desfecho. O campo "necessidade de acompanhamento" fica só nos registros antigos.

Cada atendimento guarda a justificativa selecionada e a exibe no histórico. O contato válido mais recente (ao paciente, à família ou aos dois) atualiza a justificativa vigente e o prazo do próximo retorno. Um registro retroativo mantém sua própria justificativa sem substituir a vigente.

### Situação dos prazos (v27)

Atrasado, vence hoje, **vence amanhã** (próximo dia útil: numa sexta, o que vence na segunda) e no prazo. A tela Início mostra o total que vence amanhã, e a lista "Para atender hoje e amanhã" inclui esses casos. Os registros anteriores mantêm suas justificativas para avaliar os intervalos de retorno e o indicador de acompanhamento.

### Prazos separados no histórico de atendimentos

A lista de atendimentos da internação mostra, em **Interconsulta — prazo e resultado**, o prazo (só a data) e o resultado de cada solicitação respondida pelo atendimento. Sem solicitação vinculada, a tela informa essa ausência e não atribui resultado de interconsulta. A antiga coluna **Primeiro atendimento / retorno — prazo e resultado** saiu a pedido da coordenação: esses prazos aparecem no cabeçalho da internação, no painel de prazos e no histórico do paciente.

Para primeiro atendimento de admissões anteriores a **03/11/2026**, a apresentação mostra **Fora do período de avaliação**, sem exibir um vencimento antigo como atraso desse indicador. Retornos anteriores à data de início continuam sendo avaliados pela justificativa do contato anterior. A data de início é compartilhada entre o painel e o histórico em `APP.inicioIndicadorPrimeiro`. Os campos históricos originais são preservados; a apresentação consulta separadamente o vínculo da interconsulta e o prazo clínico.

### Carregamento

A página já abre com o resultado de `apiInicio(true)` (usuário, opções e painel), embutido pelo `doGet`. Ao voltar ao início, o painel é consultado novamente. A leitura do banco é feita numa consulta só para todas as abas (ver "Desempenho"), com índices em memória para IDs e agrupamentos por admissão. Permissões, cadastros, dados clínicos e regras de prazo são lidos do banco em cada execução; não há cache entre execuções.

A própria leitura cria abas novas e acrescenta colunas novas no cabeçalho quando faltam. A migração das solicitações antigas para INTERCONSULTAS é conferida em memória e só adquire a trava quando há registros a migrar. `tests/desempenho.test.js` verifica a abertura numa consulta só, o bloqueio de acesso na execução seguinte, as alterações de cadastro na abertura seguinte e o funcionamento sem a API.
