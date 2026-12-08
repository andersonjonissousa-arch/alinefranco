// Testa o servidor (configuração, banco e API) com os serviços do Google simulados em memória.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { criarGoogleFalso } = require('./apoio/googleFalso');

function carregarSistema(opcoes) {
  const google = criarGoogleFalso(opcoes);
  const ctx = vm.createContext(Object.assign({}, google.globais));
  const pasta = path.join(__dirname, '..', 'src');
  for (const arquivo of fs.readdirSync(pasta).filter((f) => f.endsWith('.js'))) {
    vm.runInContext(fs.readFileSync(path.join(pasta, arquivo), 'utf8'), ctx, { filename: arquivo });
  }
  // O cache de leitura vale por execução no Apps Script; aqui limpamos entre chamadas.
  ctx.novaExecucao = () => vm.runInContext('_cacheTabelas = {}', ctx);
  return { ctx, google };
}

test('configurar cria as abas, semeia dados e pode rodar de novo sem duplicar', () => {
  const { ctx, google } = carregarSistema();
  ctx.configurar();
  ctx.novaExecucao();
  ctx.configurar();
  ctx.novaExecucao();

  const nomes = google.planilha.getSheets().map((a) => a.getName());
  assert.deepEqual(nomes.sort(), Object.keys(ctx.TABELAS).sort());
  assert.equal(ctx.listar('SETORES').length, ctx.SETORES_INICIAIS.length);
  assert.equal(ctx.listar('UNIDADES').length, 18);
  assert.equal(ctx.listar('DESFECHOS').length, 8);
  assert.equal(ctx.listar('PARAMETROS')[0].valor, '3');
  assert.equal(ctx.listar('JUSTIFICATIVAS').length, ctx.JUSTIFICATIVAS_INICIAIS.length);
  assert.equal(ctx.listar('FERIADOS').length, ctx.FERIADOS_NACIONAIS.length);
  const profs = ctx.listar('PROFISSIONAIS');
  assert.equal(profs.length, 1);
  assert.equal(profs[0].perfil, 'COORDENAÇÃO');
});

test('apiInicio identifica o usuário e bloqueia e-mail sem cadastro', () => {
  const { ctx, google } = carregarSistema();
  ctx.configurar();
  ctx.novaExecucao();

  const r = ctx.apiInicio();
  assert.equal(r.ok, true);
  assert.equal(r.dados.usuario.email, 'coordenacao@exemplo.com');
  assert.ok(r.dados.listas.TIPO_SOLICITACAO.length > 0);
  assert.equal(r.dados.unidades[0].setor, 'CLÍNICA PEDIÁTRICA');

  google.sessao.email = 'estranho@exemplo.com';
  ctx.novaExecucao();
  const negado = ctx.apiInicio();
  assert.equal(negado.ok, false);
  assert.match(negado.erro, /não tem acesso/);
});

test('pacientes: cadastro, busca e bloqueio de prontuário duplicado', () => {
  const { ctx } = carregarSistema();
  ctx.configurar();
  ctx.novaExecucao();

  const salvo = ctx.apiSalvarPaciente({ prontuario: '152429.0', nome: '  josé pedro de souza ' });
  assert.equal(salvo.ok, true);
  assert.equal(salvo.dados.prontuario, '152429');
  assert.equal(salvo.dados.nome, 'JOSÉ PEDRO DE SOUZA');

  ctx.novaExecucao();
  const dup = ctx.apiSalvarPaciente({ prontuario: '152429', nome: 'Outro' });
  assert.equal(dup.ok, false);
  assert.match(dup.erro, /Já existe paciente/);

  ctx.novaExecucao();
  const busca = ctx.apiBuscarPacientes('jose');
  assert.equal(busca.dados.length, 1);

  ctx.novaExecucao();
  const editado = ctx.apiSalvarPaciente({ id: salvo.dados.id, prontuario: '152429', nome: 'José Pedro de Souza Santos' });
  assert.equal(editado.ok, true);
  ctx.novaExecucao();
  assert.equal(ctx.listar('PACIENTES').length, 1);
  assert.equal(ctx.listar('PACIENTES')[0].nome, 'JOSÉ PEDRO DE SOUZA SANTOS');
});

test('pacientes: listagem inicial vazia e cadastro encontrado ao voltar à tela', () => {
  const { ctx } = carregarSistema();
  ctx.configurar();
  ctx.novaExecucao();

  const vazio = ctx.apiListarPacientes();
  assert.equal(vazio.ok, true, vazio.erro);
  assert.equal(vazio.dados.total, 0);
  assert.equal(vazio.dados.pagina, 1);
  assert.equal(vazio.dados.paginas, 1);
  assert.equal(vazio.dados.pacientes.length, 0);

  const salvo = ctx.apiSalvarPaciente({ prontuario: '7', nome: 'Paciente de teste' });
  assert.equal(salvo.ok, true, salvo.erro);
  ctx.novaExecucao();
  const lista = ctx.apiListarPacientes({ termo: '', pagina: 1 });
  assert.equal(lista.dados.total, 1);
  assert.equal(lista.dados.pacientes[0].id, salvo.dados.id);

  ctx.novaExecucao();
  const busca = ctx.apiListarPacientes({ termo: '7' });
  assert.equal(busca.dados.total, 1);
  assert.equal(busca.dados.pacientes[0].id, salvo.dados.id);
  assert.equal(ctx.apiBuscarPacientes('').dados.length, 0); // A busca usada nos seletores continua igual.
});

test('pacientes: páginas sem omissões, ordenação por nome e filtro além dos primeiros 20', () => {
  const { ctx } = carregarSistema();
  ctx.configurar();
  for (let i = 24; i >= 0; i--) {
    const r = ctx.apiSalvarPaciente({ prontuario: String(100 + i), nome: 'Paciente ' + String(i).padStart(2, '0') });
    assert.equal(r.ok, true, r.erro);
    ctx.novaExecucao();
  }
  const primeira = ctx.apiListarPacientes({ pagina: 1 }).dados;
  const segunda = ctx.apiListarPacientes({ pagina: 2 }).dados;
  assert.equal(primeira.total, 25);
  assert.equal(primeira.paginas, 2);
  assert.equal(primeira.tamanho_pagina, 20);
  assert.equal(primeira.pacientes.length, 20);
  assert.equal(segunda.pacientes.length, 5);
  const todos = [...primeira.pacientes, ...segunda.pacientes];
  assert.equal(new Set(todos.map(p => p.id)).size, 25);
  assert.equal(todos[0].nome, 'PACIENTE 00');
  assert.equal(todos[24].nome, 'PACIENTE 24');
  assert.equal(ctx.apiListarPacientes({ pagina: 99 }).dados.pagina, 2);
  for (const pagina of [-1, 0, 'inválida', Infinity]) {
    assert.equal(ctx.apiListarPacientes({ pagina }).dados.pagina, 1);
  }
  const nome = ctx.apiListarPacientes({ termo: 'paciénte', pagina: 2 }).dados;
  assert.equal(nome.total, 25);
  assert.equal(nome.pacientes.length, 5);
  const prontuario = ctx.apiListarPacientes({ termo: '124', pagina: 2 }).dados;
  assert.equal(prontuario.total, 1);
  assert.equal(prontuario.pagina, 1);
  assert.equal(prontuario.pacientes[0].prontuario, '124');
  assert.equal(ctx.apiListarPacientes({ termo: '12' }).dados.total, 0); // Prontuário exato.
});

test('pacientes: listagem não permite acesso por usuário sem cadastro', () => {
  const { ctx, google } = carregarSistema();
  ctx.configurar();
  google.sessao.email = 'sem-acesso@exemplo.com';
  ctx.novaExecucao();
  const negado = ctx.apiListarPacientes();
  assert.equal(negado.ok, false);
  assert.match(negado.erro, /não tem acesso/);
});

test('cadastros exigem coordenação e validam e-mail', () => {
  const { ctx, google } = carregarSistema();
  ctx.configurar();
  ctx.novaExecucao();

  const invalido = ctx.apiSalvarProfissional({ nome: 'Elane', email: 'elane', categoria: 'PROFISSIONAL DA EMPRESA', perfil: 'PROFISSIONAL' });
  assert.equal(invalido.ok, false);

  ctx.novaExecucao();
  const ok = ctx.apiSalvarProfissional({ nome: 'Elane', email: 'Elane@Exemplo.com', categoria: 'PROFISSIONAL DA EMPRESA', perfil: 'PROFISSIONAL' });
  assert.equal(ok.ok, true);
  assert.equal(ok.dados.profissionais.length, 2);

  google.sessao.email = 'elane@exemplo.com';
  ctx.novaExecucao();
  const negado = ctx.apiSalvarSetor({ nome: 'NOVO' });
  assert.equal(negado.ok, false);
  assert.match(negado.erro, /Somente a coordenação/);
});

function sistemaComAdmissao() {
  const sis = carregarSistema();
  const { ctx } = sis;
  ctx.configurar();
  ctx.novaExecucao();
  vm.runInContext("hoje = function () { return '2026-10-20'; }; agora = function () { return '2026-10-20 12:00'; }", ctx);
  const j = ctx.listar('JUSTIFICATIVAS').find((x) => x.nome === 'POUCOS RECURSOS DE ENFRENTAMENTO');
  // POUCOS RECURSOS é prioridade MODERADA; nos testes o prazo dela fica em 2 dias úteis.
  const moderada = ctx.listar('PRIORIDADES').find((p) => p.tipo === 'SEGUIMENTO' && p.nome === 'MODERADA');
  ctx.apiSalvarPrioridade({ ...moderada, prazo: '2' });
  ctx.novaExecucao();
  const paciente = ctx.apiSalvarPaciente({ prontuario: '161349', nome: 'Francisca Kelyane' }).dados;
  ctx.novaExecucao();
  const unidade = ctx.listar('UNIDADES').find((u) => u.nome === 'CM 2');
  const desfecho = (nome) => ctx.listar('DESFECHOS').find((d) => d.nome === nome);
  const admitir = (extra = {}) => {
    ctx.novaExecucao();
    const r = ctx.apiSalvarAdmissao({
      paciente_id: paciente.id, unidade_id: unidade.id, data_admissao: '2026-10-09',
      necessidade_acompanhamento: 'PACIENTE', justificativa_id: j.id, ...extra
    });
    ctx.novaExecucao();
    return r;
  };
  const atender = (adm, extra) => {
    ctx.novaExecucao();
    // v27: o 1º atendimento exige a descrição da demanda; o teste informa uma quando a admissão ainda não tem.
    const semDescricao = !(ctx.buscarPorId('ADMISSOES', adm.id) || {}).descricao_demanda;
    ctx.novaExecucao();
    const r = ctx.apiRegistrarAtendimento({ observacao: 'Observação de teste', admissao_id: adm.id, data: '2026-10-14', hora: '10:00', publico: 'PACIENTE',
      tipo_atendimento: extra && extra.interconsulta_id ? 'INTERCONSULTA' : 'BUSCA ATIVA',
      ...(semDescricao ? { descricao_demanda: 'HUMOR DEPRIMIDO OU ANSIOSO' } : {}), ...extra });
    ctx.novaExecucao();
    return r;
  };
  return { ...sis, j, moderada, paciente, unidade, desfecho, admitir, atender };
}

test('fluxo separado: entrada cria ID e aparece para atendimento sem exigir dados clínicos', () => {
  const { ctx, paciente, unidade } = sistemaComAdmissao();
  const motivo = ctx.listar('MOTIVOS_SOLICITACAO').find(m => m.prioridade_id);
  const entrada = ctx.apiSalvarEntradaAdmissao({
    paciente_id: paciente.id, data_admissao: '2026-10-20', unidade_id: unidade.id,
    tipo_solicitacao: 'EQUIPE', motivo_solicitacao_id: motivo.id,
    data_solicitacao: '2026-10-20', hora_solicitacao: '08:00', observacoes: 'Entrada de teste',
    descricao_demanda: 'Não pertence à entrada', necessidade_acompanhamento: 'PACIENTE',
    desfecho_id: 'ignorado', data_desfecho: '2026-10-20'
  });
  assert.equal(entrada.ok, true, entrada.erro);
  const a = entrada.dados.admissao;
  assert.ok(a.id);
  assert.equal(a.status, 'AGUARDANDO 1º ATENDIMENTO');
  assert.equal(a.observacoes, 'Entrada de teste');
  assert.equal(a.descricao_demanda, '');
  assert.equal(a.necessidade_acompanhamento, '');
  assert.equal(a.desfecho_id, '');
  assert.ok(a.prazo_primeiro_atendimento);
  assert.equal(a.prazo_resposta, '');
  assert.equal(entrada.dados.interconsultas.length, 0);
  assert.equal(entrada.dados.atendimentos.length, 0);
  ctx.novaExecucao();
  const lista = ctx.apiGestao({ setor_id: unidade.setor_id, unidade_id: unidade.id });
  assert.equal(lista.ok, true, lista.erro);
  assert.equal(lista.dados.itens[0].id, a.id);
  assert.equal(lista.dados.resumo.aguardando_primeiro, 1);
});

test('fluxo separado: editar entrada preserva acompanhamento, registros e histórico de desfecho', () => {
  const { ctx, paciente, unidade, j, admitir, atender, desfecho } = sistemaComAdmissao();
  const a = admitir().dados.admissao;
  const clinico = ctx.apiSalvarAcompanhamento({
    id: a.id, descricao_demanda: 'ADESÃO AO TRATAMENTO',
    necessidade_acompanhamento: 'PACIENTE', justificativa_id: j.id,
    data_admissao: '2026-10-20', paciente_id: 'ignorado', unidade_id: 'ignorada'
  });
  assert.equal(clinico.ok, true, clinico.erro);
  assert.equal(clinico.dados.admissao.data_admissao, a.data_admissao);
  assert.equal(clinico.dados.admissao.paciente_id, paciente.id);
  const at = atender(a, { data: '2026-10-14' }).dados.atendimentos[0];
  ctx.novaExecucao();
  const fim = ctx.apiSalvarDesfechoAdmissao({ id: a.id, desfecho_id: desfecho('ALTA PSICOLÓGICA').id, data_desfecho: '2026-10-15' });
  assert.equal(fim.ok, true, fim.erro);
  const historicoId = fim.dados.desfechos[0].id;
  ctx.novaExecucao();
  const alterada = ctx.apiSalvarEntradaAdmissao({ id: a.id, observacoes: 'Entrada corrigida' });
  assert.equal(alterada.ok, true, alterada.erro);
  assert.equal(alterada.dados.admissao.id, a.id);
  assert.equal(alterada.dados.admissao.unidade_id, unidade.id);
  assert.equal(alterada.dados.admissao.descricao_demanda, 'ADESÃO AO TRATAMENTO');
  assert.equal(alterada.dados.admissao.justificativa_id, j.id);
  assert.equal(alterada.dados.admissao.desfecho_id, desfecho('ALTA PSICOLÓGICA').id);
  assert.equal(alterada.dados.atendimentos[0].id, at.id);
  assert.equal(alterada.dados.desfechos.length, 1);
  assert.equal(alterada.dados.desfechos[0].id, historicoId);
});

test('fluxo separado: acompanhamento não altera entrada nem apaga campos omitidos', () => {
  const { ctx, paciente, unidade, j } = sistemaComAdmissao();
  const entrada = ctx.apiSalvarEntradaAdmissao({
    paciente_id: paciente.id, data_admissao: '2026-10-09', unidade_id: unidade.id,
    tipo_solicitacao: 'EQUIPE', data_solicitacao: '2026-10-10', hora_solicitacao: '09:00',
    para_quem: 'FAMILIAR', familiar_nome: 'Familiar fictício', familiar_parentesco: 'Irmã', observacoes: 'Entrada'
  });
  assert.equal(entrada.ok, true, entrada.erro);
  const a = entrada.dados.admissao;
  ctx.novaExecucao();
  let r = ctx.apiSalvarAcompanhamento({ id: a.id, necessidade_acompanhamento: 'PACIENTE', justificativa_id: j.id, descricao_demanda: 'COMUNICAÇÃO' });
  assert.equal(r.ok, true, r.erro);
  ctx.novaExecucao();
  r = ctx.apiSalvarAcompanhamento({ id: a.id, descricao_demanda: 'ADESÃO AO TRATAMENTO' });
  assert.equal(r.ok, true, r.erro);
  const b = r.dados.admissao;
  for (const campo of ['paciente_id', 'data_admissao', 'unidade_id', 'tipo_solicitacao', 'data_solicitacao', 'hora_solicitacao', 'para_quem', 'familiar_nome', 'familiar_parentesco', 'observacoes']) {
    assert.equal(b[campo], a[campo], campo);
  }
  assert.equal(b.necessidade_acompanhamento, 'PACIENTE');
  assert.equal(b.justificativa_id, j.id);
  const invalido = ctx.apiSalvarAcompanhamento({ id: a.id, justificativa_id: 'inexistente' });
  assert.equal(invalido.ok, false);
  assert.match(invalido.erro, /Justificativa não encontrada/);
});

test('fluxo separado: desfecho é independente, valida datas e pode ser corrigido sem apagar dados clínicos', () => {
  const { ctx, j, admitir, atender, desfecho } = sistemaComAdmissao();
  const a = admitir().dados.admissao;
  const at = atender(a, { data: '2026-10-14' }).dados.atendimentos[0];
  ctx.novaExecucao();
  const invalido = ctx.apiSalvarDesfechoAdmissao({ id: a.id, desfecho_id: desfecho('ALTA').id, data_desfecho: '2026-10-13' });
  assert.equal(invalido.ok, false);
  assert.match(invalido.erro, /antes do último atendimento/);
  ctx.novaExecucao();
  let r = ctx.apiSalvarDesfechoAdmissao({ id: a.id, desfecho_id: desfecho('ALTA').id, data_desfecho: '2026-10-15', justificativa_id: '' });
  assert.equal(r.ok, true, r.erro);
  assert.equal(r.dados.admissao.status, 'ENCERRADA');
  assert.equal(r.dados.admissao.justificativa_id, j.id);
  assert.equal(r.dados.atendimentos[0].id, at.id);
  assert.equal(r.dados.desfechos.length, 1);
  const hid = r.dados.desfechos[0].id;
  ctx.novaExecucao();
  r = ctx.apiSalvarDesfechoAdmissao({ id: a.id, data_desfecho: '2026-10-16' });
  assert.equal(r.ok, true, r.erro);
  assert.equal(r.dados.desfechos[0].id, hid);
  assert.equal(r.dados.desfechos[0].data, '2026-10-16');
  ctx.novaExecucao();
  r = ctx.apiSalvarDesfechoAdmissao({ id: a.id, desfecho_id: '', data_desfecho: '' });
  assert.equal(r.ok, true, r.erro);
  assert.equal(r.dados.desfechos.length, 0);
  assert.equal(r.dados.admissao.status, 'EM ACOMPANHAMENTO');
  assert.equal(r.dados.admissao.justificativa_id, j.id);
});

test('fluxo separado: retomada mantém ID e nova internação mantém os históricos independentes', () => {
  const { ctx, paciente, unidade, j, admitir, atender, desfecho } = sistemaComAdmissao();
  const primeira = admitir().dados.admissao;
  atender(primeira, { data: '2026-10-14' });
  ctx.novaExecucao();
  assert.equal(ctx.apiSalvarDesfechoAdmissao({ id: primeira.id, desfecho_id: desfecho('ALTA PSICOLÓGICA').id, data_desfecho: '2026-10-15' }).ok, true);
  ctx.novaExecucao();
  assert.equal(ctx.apiGestao({}).dados.itens.length, 0);
  assert.equal(ctx.apiGestao({ incluir_encerrados: 'SIM' }).dados.itens[0].id, primeira.id);
  assert.equal(ctx.apiSalvarAcompanhamento({ id: primeira.id, descricao_demanda: 'COMUNICAÇÃO' }).ok, false);
  ctx.novaExecucao();
  const retomada = ctx.apiRetomarAcompanhamento({ id: primeira.id, data: '2026-10-16', necessidade_acompanhamento: 'PACIENTE', justificativa_id: j.id });
  assert.equal(retomada.ok, true, retomada.erro);
  assert.equal(retomada.dados.admissao.id, primeira.id);
  assert.equal(retomada.dados.admissao.status, 'EM ACOMPANHAMENTO');
  assert.equal(retomada.dados.desfechos.length, 1);
  ctx.novaExecucao();
  assert.equal(ctx.apiSalvarDesfechoAdmissao({ id: primeira.id, desfecho_id: desfecho('ALTA').id, data_desfecho: '2026-10-17' }).ok, true);
  ctx.novaExecucao();
  const segunda = ctx.apiSalvarEntradaAdmissao({ paciente_id: paciente.id, data_admissao: '2026-10-19', unidade_id: unidade.id });
  assert.equal(segunda.ok, true, segunda.erro);
  assert.notEqual(segunda.dados.admissao.id, primeira.id);
  assert.equal(segunda.dados.atendimentos.length, 0);
  assert.equal(segunda.dados.desfechos.length, 0);
  ctx.novaExecucao();
  const registro = ctx.apiRegistrarAtendimento({ observacao: 'Observação de teste', admissao_id: segunda.dados.admissao.id, data: '2026-10-20', hora: '10:00', publico: 'PACIENTE', tipo_atendimento: 'BUSCA ATIVA',
    descricao_demanda: 'HUMOR DEPRIMIDO OU ANSIOSO', justificativa_id: j.id });
  assert.equal(registro.ok, true, registro.erro);
  assert.equal(registro.dados.atendimentos.length, 1);
  assert.equal(registro.dados.atendimentos[0].admissao_id, segunda.dados.admissao.id);
  ctx.novaExecucao();
  const historico = ctx.apiObterAdmissao(primeira.id).dados;
  assert.equal(historico.atendimentos.length, 1);
  assert.equal(historico.atendimentos[0].admissao_id, primeira.id);
  assert.equal(historico.desfechos.length, 2);
  assert.equal(historico.outras_admissoes[0].id, segunda.dados.admissao.id);
  assert.equal(ctx.listar('PACIENTES').length, 1);
  assert.equal(ctx.listar('ADMISSOES').length, 2);
  assert.equal(ctx.apiSalvarDesfechoAdmissao({ id: primeira.id, desfecho_id: '', data_desfecho: '' }).ok, false, 'Não reabre internação antiga enquanto outra está aberta');
});

test('fluxo separado: APIs validam acesso e ID sem criar registros indevidos', () => {
  const { ctx, google, paciente, unidade, admitir } = sistemaComAdmissao();
  const a = admitir().dados.admissao;
  for (const api of ['apiSalvarAcompanhamento', 'apiSalvarDesfechoAdmissao']) {
    assert.equal(ctx[api]({}).ok, false);
    assert.equal(ctx[api]({ id: 'inexistente' }).ok, false);
  }
  assert.equal(ctx.apiSalvarEntradaAdmissao({ id: 'inexistente', paciente_id: paciente.id, data_admissao: '2026-10-19', unidade_id: unidade.id }).ok, false);
  assert.equal(ctx.apiSalvarEntradaAdmissao({ id: a.id, paciente_id: 'outro' }).ok, false);
  assert.equal(ctx.listar('ADMISSOES').length, 1);
  google.sessao.email = 'sem-acesso@exemplo.com';
  ctx.novaExecucao();
  for (const api of ['apiSalvarEntradaAdmissao', 'apiSalvarAcompanhamento', 'apiSalvarDesfechoAdmissao']) {
    const r = ctx[api]({ id: a.id });
    assert.equal(r.ok, false);
    assert.match(r.erro, /não tem acesso/);
  }
});

test('fluxo separado: cadastro de tipos de desfecho continua independente do registro na admissão', () => {
  const { ctx, admitir } = sistemaComAdmissao();
  const a = admitir().dados.admissao;
  const cadastro = ctx.apiSalvarDesfecho({ nome: 'Desfecho fictício', encerra_admissao: 'NÃO', ativo: 'SIM' });
  assert.equal(cadastro.ok, true, cadastro.erro);
  const tipo = cadastro.dados.desfechos.find(d => d.nome === 'DESFECHO FICTÍCIO');
  assert.ok(tipo);
  ctx.novaExecucao();
  const registro = ctx.apiSalvarDesfechoAdmissao({ id: a.id, desfecho_id: tipo.id, data_desfecho: '2026-10-15' });
  assert.equal(registro.ok, true, registro.erro);
  assert.equal(registro.dados.admissao.status, 'ACOMPANHAMENTO ENCERRADO');
  assert.equal(registro.dados.desfechos[0].desfecho_id, tipo.id);
});

test('admissão: abre aguardando o 1º atendimento e impede outra admissão aberta do paciente', () => {
  const { admitir } = sistemaComAdmissao();
  const r1 = admitir();
  assert.equal(r1.ok, true, r1.erro);
  const adm = r1.dados.admissao;
  assert.equal(adm.status, 'AGUARDANDO 1º ATENDIMENTO');
  assert.equal(adm.prazo_primeiro_atendimento, '2026-10-15'); // 3 dias úteis após sex 09/10, pulando o feriado de 12/10
  assert.equal(adm.primeiro_no_prazo, 'NÃO'); // hoje = 20/10 e ninguém atendeu
  assert.equal(adm.situacao, 'ATRASADO');

  const r2 = admitir({ data_admissao: '2026-10-15' });
  assert.equal(r2.ok, false);
  assert.match(r2.erro, /já tem uma admissão aberta/);
});

test('atendimentos: todo atendimento conta para os prazos, inclusive só à família (v27), e quantidade de familiares', () => {
  const { ctx, admitir, atender } = sistemaComAdmissao();
  const adm = admitir().dados.admissao;

  // Atendimento só à família já vale como 1º atendimento (prazo 15/10: 3 dias úteis após sex 09/10, sem o feriado de 12/10).
  const fam = atender(adm, { data: '2026-10-13', publico: 'FAMÍLIA', quantidade: '3' });
  assert.equal(fam.ok, true, fam.erro);
  assert.equal(Number(fam.dados.atendimentos[0].quantidade), 3);
  assert.equal(fam.dados.atendimentos[0].conta_prazo, 'SIM');
  assert.equal(fam.dados.atendimentos[0].paciente_impossibilitado, '');
  assert.equal(fam.dados.admissao.status, 'EM ACOMPANHAMENTO');
  assert.equal(fam.dados.admissao.primeiro_atendimento, '2026-10-13');
  assert.equal(fam.dados.admissao.primeiro_no_prazo, 'SIM');
  assert.equal(fam.dados.admissao.proximo_prazo, '2026-10-15');

  const pac = atender(adm, { data: '2026-10-14' });
  assert.equal(pac.ok, true, pac.erro);
  assert.equal(pac.dados.atendimentos[0].tipo_prazo, 'RETORNO');
  assert.equal(pac.dados.atendimentos[0].no_prazo, 'SIM');
  assert.equal(pac.dados.admissao.proximo_prazo, '2026-10-16');
  assert.equal(pac.dados.atendimentos[0].categoria, 'PROFISSIONAL DA EMPRESA');

  const fam2 = atender(adm, { data: '2026-10-16', publico: 'FAMÍLIA', quantidade: '2' });
  assert.equal(fam2.dados.atendimentos[0].conta_prazo, 'SIM');
  assert.equal(fam2.dados.atendimentos[0].no_prazo, 'SIM');
  assert.equal(fam2.dados.admissao.proximo_prazo, '2026-10-20');
  assert.equal(fam2.dados.admissao.situacao, 'VENCE HOJE');

  // Paciente e família: o paciente mais os familiares informados.
  const ambos = atender(adm, { data: '2026-10-19', publico: 'PACIENTE E FAMÍLIA', quantidade: '2' });
  assert.equal(ambos.ok, true, ambos.erro);
  assert.equal(ambos.dados.atendimentos[0].publico, 'PACIENTE E FAMÍLIA');
  assert.equal(Number(ambos.dados.atendimentos[0].quantidade), 2);
  assert.equal(ambos.dados.atendimentos[0].conta_prazo, 'SIM');
  assert.equal(ambos.dados.admissao.proximo_prazo, '2026-10-21');

  const futuro = atender(adm, { data: '2026-10-21' });
  assert.equal(futuro.ok, false);
  const antes = atender(adm, { data: '2026-10-08' });
  assert.equal(antes.ok, false);

  // Excluir o atendimento ao paciente não muda o 1º atendimento, que foi o da família em 13/10.
  ctx.novaExecucao();
  const excl = ctx.apiExcluirAtendimento(pac.dados.atendimentos[0].id);
  assert.equal(excl.ok, true, excl.erro);
  assert.equal(excl.dados.admissao.primeiro_atendimento, '2026-10-13');
  // Sem ele, o 1º atendimento passa a ser o da família de 16/10 (prazo era 15/10).
  ctx.novaExecucao();
  const excl2 = ctx.apiExcluirAtendimento(fam.dados.atendimentos[0].id);
  assert.equal(excl2.ok, true, excl2.erro);
  assert.equal(excl2.dados.admissao.primeiro_atendimento, '2026-10-16');
  assert.equal(excl2.dados.admissao.primeiro_no_prazo, 'NÃO');
});

test('residente: categoria gravada no atendimento', () => {
  const { ctx, admitir, atender } = sistemaComAdmissao();
  const adm = admitir().dados.admissao;
  ctx.apiSalvarProfissional({ nome: 'Iohana', email: 'iohana@exemplo.com', categoria: 'RESIDENTE', perfil: 'PROFISSIONAL' });
  ctx.novaExecucao();
  const residente = ctx.listar('PROFISSIONAIS').find((p) => p.email === 'iohana@exemplo.com');
  const r = atender(adm, { profissional_id: residente.id });
  assert.equal(r.dados.atendimentos[0].categoria, 'RESIDENTE');
  assert.equal(r.dados.atendimentos[0].profissional_nome, 'IOHANA');
});

test('desfecho psicológico mantém a admissão; retomada recomeça; saída do hospital encerra e libera nova admissão', () => {
  const { ctx, desfecho, admitir, atender, paciente, unidade, j } = sistemaComAdmissao();
  const adm = admitir().dados.admissao;
  atender(adm, { data: '2026-10-13' });
  const base = { id: adm.id, paciente_id: paciente.id, unidade_id: unidade.id, data_admissao: '2026-10-09',
    necessidade_acompanhamento: 'PACIENTE', justificativa_id: j.id };

  const alta = ctx.apiSalvarAdmissao({ ...base, desfecho_id: desfecho('ALTA PSICOLÓGICA').id, data_desfecho: '2026-10-15' });
  assert.equal(alta.ok, true, alta.erro);
  assert.equal(alta.dados.admissao.status, 'ACOMPANHAMENTO ENCERRADO');
  assert.equal(alta.dados.admissao.aberta, true);
  ctx.novaExecucao();
  assert.equal(atender(adm, { data: '2026-10-19' }).ok, false); // precisa retomar antes

  ctx.novaExecucao();
  assert.equal(admitir({ data_admissao: '2026-10-16' }).ok, false); // ainda internado: mesma admissão

  ctx.novaExecucao();
  const ret = ctx.apiRetomarAcompanhamento({ id: adm.id, data: '2026-10-19' });
  assert.equal(ret.ok, true, ret.erro);
  assert.equal(ret.dados.admissao.status, 'EM ACOMPANHAMENTO');
  assert.equal(ret.dados.admissao.proximo_prazo, '2026-10-21');
  assert.match(ret.dados.admissao.observacoes, /retomado em 19\/10\/2026/);

  const r2 = atender(adm, { data: '2026-10-20' });
  assert.equal(r2.dados.atendimentos[0].no_prazo, 'SIM');

  ctx.novaExecucao();
  const saiu = ctx.apiSalvarAdmissao({ ...base, desfecho_id: desfecho('ALTA').id, data_desfecho: '2026-10-20' });
  assert.equal(saiu.ok, true, saiu.erro);
  assert.equal(saiu.dados.admissao.status, 'ENCERRADA');
  assert.equal(saiu.dados.admissao.proximo_prazo, '');

  const nova = admitir({ data_admissao: '2026-10-20' });
  assert.equal(nova.ok, true, nova.erro);
  assert.equal(nova.dados.admissao.prazo_primeiro_atendimento, '2026-10-23');
  assert.equal(nova.dados.outras_admissoes.length, 1);
});

test('parâmetro do prazo do 1º atendimento e prazo da prioridade de seguimento recalculam as admissões abertas', () => {
  const { ctx, admitir, atender, moderada } = sistemaComAdmissao();
  const adm = admitir().dados.admissao;
  const p = ctx.listar('PARAMETROS')[0];
  const r = ctx.apiSalvarParametro({ id: p.id, valor: '5' });
  assert.equal(r.ok, true, r.erro);
  ctx.novaExecucao();
  assert.equal(ctx.buscarPorId('ADMISSOES', adm.id).prazo_primeiro_atendimento, '2026-10-19'); // 5 úteis, sem 12/10
  assert.equal(ctx.apiSalvarParametro({ id: p.id, valor: 'três' }).ok, false);

  atender(adm, { data: '2026-10-14' });
  ctx.apiSalvarPrioridade({ ...moderada, prazo: '5' });
  ctx.novaExecucao();
  assert.equal(ctx.buscarPorId('ADMISSOES', adm.id).proximo_prazo, '2026-10-21');
  ctx.novaExecucao();
  const lista = ctx.apiListarAdmissoes({ abertas: 'SIM' });
  assert.equal(lista.dados[0].situacao, 'VENCE AMANHÃ'); // hoje é 20/10; o prazo é 21/10
});

test('compilado pela API e exportação para uma planilha nova', () => {
  const { ctx, google, admitir, atender } = sistemaComAdmissao();
  const adm = admitir().dados.admissao;
  atender(adm, { data: '2026-10-14' });
  atender(adm, { data: '2026-10-16', publico: 'FAMÍLIA', quantidade: '2', paciente_impossibilitado: 'NÃO' });

  const c = ctx.apiCompilado({ ano: '2026', mes: '10', eixo: 'UNIDADE', grupo: 'TODOS' });
  assert.equal(c.ok, true, c.erro);
  const cm2 = c.dados.colunas.findIndex((x) => x.nome === 'CM 2');
  const linha = (t, rot) => c.dados.secoes.find((s) => s.titulo.startsWith(t)).linhas.find((l) => l.rotulo.startsWith(rot));
  assert.equal(linha('Atendimentos', 'PACIENTE').valores[cm2], 1);
  assert.equal(linha('Atendimentos', 'FAMÍLIA').valores[cm2], 2);
  assert.equal(linha('1º atendimento', 'NO PRAZO').valores[cm2], 1);
  assert.match(c.dados.secoes.find((s) => s.titulo.startsWith('1º atendimento')).titulo, /até 3 dia/);

  assert.equal(ctx.apiCompilado({ ano: '2026', eixo: 'UNIDADE' }).ok, false); // falta o mês

  ctx.novaExecucao();
  const exp = ctx.apiExportarCompilado({ ano: '2026', mes: '10', eixo: 'UNIDADE', grupo: 'EMPRESA' });
  assert.equal(exp.ok, true, exp.erro);
  const criada = google.criadas[0];
  assert.match(criada.getName(), /COMPILADO OUTUBRO DE 2026 — Profissionais da empresa/);
  const aba = criada.getSheets()[0];
  assert.equal(aba.getName(), 'Compilado');
  assert.equal(aba.linhas[0][0], 'COMPILADO OUTUBRO DE 2026');
  assert.ok(google.planilha.getSheetByName('ADMISSOES')); // o banco não foi mexido
});

test('registro do dia: reuniões e atividades gerenciais, com exclusão só pelo autor ou coordenação', () => {
  const { ctx, google, unidade } = sistemaComAdmissao();
  const reu = ctx.apiRegistrarReuniao({ data: '2026-10-19', unidade_id: unidade.id, tipo: 'GRUPO', quantidade: '2' });
  assert.equal(reu.ok, true, reu.erro);
  assert.equal(reu.dados.reunioes.length, 1);
  assert.equal(reu.dados.reunioes[0].unidade_nome, 'CM 2');
  ctx.novaExecucao();
  assert.equal(ctx.apiRegistrarReuniao({ data: '2026-10-19', tipo: 'GRUPO' }).ok, false); // sem unidade
  ctx.novaExecucao();
  const ger = ctx.apiRegistrarGerencial({ data: '2026-10-19', tipo: 'TREINAMENTO', quantidade: '1' });
  assert.equal(ger.ok, true, ger.erro);
  assert.equal(ger.dados.gerenciais.length, 1);
  ctx.novaExecucao();
  assert.equal(ctx.apiRegistrarGerencial({ data: '2026-10-19', tipo: 'INVENTADO' }).ok, false);

  ctx.novaExecucao();
  ctx.apiSalvarProfissional({ nome: 'Elane', email: 'elane@exemplo.com', categoria: 'PROFISSIONAL DA EMPRESA', perfil: 'PROFISSIONAL' });
  google.sessao.email = 'elane@exemplo.com';
  ctx.novaExecucao();
  const negado = ctx.apiExcluirGerencial(ger.dados.gerenciais[0].id);
  assert.equal(negado.ok, false);
  google.sessao.email = 'coordenacao@exemplo.com';
  ctx.novaExecucao();
  assert.equal(ctx.apiExcluirGerencial(ger.dados.gerenciais[0].id).dados.gerenciais.length, 0);

  ctx.novaExecucao();
  const c = ctx.apiCompilado({ ano: '2026', mes: '10', eixo: 'UNIDADE' }).dados;
  const grupo = c.secoes.find((s) => s.titulo === 'Atividades de equipe').linhas.find((l) => l.rotulo === 'GRUPO');
  assert.equal(grupo.total, 2);
});

test('histórico de desfechos: retomada preserva o desfecho anterior; correção não duplica; apagar remove', () => {
  const { ctx, desfecho, admitir, atender, paciente, unidade, j } = sistemaComAdmissao();
  const adm = admitir().dados.admissao;
  atender(adm, { data: '2026-10-13' });
  const base = { id: adm.id, paciente_id: paciente.id, unidade_id: unidade.id, data_admissao: '2026-10-09',
    necessidade_acompanhamento: 'PACIENTE', justificativa_id: j.id };
  const salvar = (extra) => { ctx.novaExecucao(); const r = ctx.apiSalvarAdmissao({ ...base, ...extra }); ctx.novaExecucao(); return r; };

  // Lança recusa por engano e corrige para alta psicológica: continua 1 registro.
  salvar({ desfecho_id: desfecho('RECUSA').id, data_desfecho: '2026-10-14' });
  const corrigido = salvar({ desfecho_id: desfecho('ALTA PSICOLÓGICA').id, data_desfecho: '2026-10-15' });
  assert.equal(corrigido.dados.desfechos.length, 1);
  assert.equal(corrigido.dados.desfechos[0].desfecho_nome, 'ALTA PSICOLÓGICA');

  // Apagar o desfecho (lançado por engano) remove o registro; lançar de novo cria um só.
  assert.equal(salvar({}).dados.desfechos.length, 0);
  salvar({ desfecho_id: desfecho('ALTA PSICOLÓGICA').id, data_desfecho: '2026-10-15' });

  // Retomada: o registro fica no histórico e não é mais o vigente.
  const ret = ctx.apiRetomarAcompanhamento({ id: adm.id, data: '2026-10-16' });
  assert.equal(ret.ok, true, ret.erro);
  assert.equal(ret.dados.desfechos.length, 1);
  assert.equal(ret.dados.desfechos[0].vigente, 'NÃO');

  atender(adm, { data: '2026-10-19' });
  const antesDaRetomada = salvar({ desfecho_id: desfecho('ALTA').id, data_desfecho: '2026-10-15' });
  assert.equal(antesDaRetomada.ok, false);
  const alta = salvar({ desfecho_id: desfecho('ALTA').id, data_desfecho: '2026-10-20' });
  assert.equal(alta.ok, true, alta.erro);
  assert.equal(alta.dados.desfechos.length, 2);
  assert.deepEqual(Array.from(alta.dados.desfechos, (d) => d.desfecho_nome), ['ALTA PSICOLÓGICA', 'ALTA']);

  const c = ctx.apiCompilado({ ano: '2026', mes: '10', eixo: 'UNIDADE' }).dados;
  const linhas = c.secoes.find((s) => s.titulo === 'Desfechos').linhas;
  assert.equal(linhas.find((l) => l.rotulo === 'TOTAL').total, 2);
  assert.equal(linhas.find((l) => l.rotulo === 'ALTA PSICOLÓGICA').total, 1);
  assert.equal(linhas.find((l) => l.rotulo.startsWith('… saídas')).total, 1);
});

test('solicitação: prazo em dias úteis pela prioridade do motivo, familiar, motivo sem prioridade e compilado', () => {
  const { ctx, admitir, atender } = sistemaComAdmissao();
  const motivo = (nome) => ctx.listar('MOTIVOS_SOLICITACAO').find((m) => m.nome === nome);
  const sol = { tipo_solicitacao: 'EQUIPE', data_solicitacao: '2026-10-19', hora_solicitacao: '8:00' };

  const semNome = admitir({ ...sol, motivo_solicitacao_id: motivo('RISCO DE SUICÍDIO').id, para_quem: 'FAMILIAR' });
  assert.equal(semNome.ok, false);
  assert.match(semNome.erro, /familiar/);

  const r = admitir({ ...sol, motivo_solicitacao_id: motivo('RISCO DE SUICÍDIO').id, para_quem: 'FAMILIAR', familiar_nome: 'maria', familiar_parentesco: 'mãe' });
  assert.equal(r.ok, true, r.erro);
  const adm = r.dados.admissao;
  assert.equal(adm.hora_solicitacao, '08:00');
  assert.equal(adm.familiar_parentesco, 'MÃE');
  assert.equal(adm.prioridade_solicitacao, 'ALTA');
  assert.equal(adm.prazo_resposta, '2026-10-20'); // ALTA: 1 dia útil, sem contar o dia da solicitação
  assert.equal(adm.resposta_no_prazo, 'EM ANDAMENTO'); // agora = 20/10 12:00: vale até o fim do dia
  assert.equal(adm.aguardando_resposta, true);
  assert.equal(adm.situacao, 'ATRASADO'); // vem do 1º atendimento (prazo 15/10)
  assert.equal(adm.motivo_nome, 'RISCO DE SUICÍDIO');
  assert.equal(adm.prioridade_demanda, 'MODERADA'); // da justificativa POUCOS RECURSOS

  const semHora = atender(adm, { hora: '' });
  assert.equal(semHora.ok, false);
  const futuro = atender(adm, { data: '2026-10-20', hora: '13:00' });
  assert.equal(futuro.ok, false);

  // Solicitação para familiar: atendimento à família responde, mesmo sem o paciente impossibilitado.
  const resp = atender(adm, { data: '2026-10-19', hora: '10:30', publico: 'FAMÍLIA', quantidade: '1', paciente_impossibilitado: 'NÃO' });
  assert.equal(resp.ok, true, resp.erro);
  assert.equal(resp.dados.admissao.momento_resposta, '2026-10-19 10:30');
  assert.equal(Number(resp.dados.admissao.dias_resposta), 0); // no mesmo dia
  assert.equal(resp.dados.admissao.resposta_no_prazo, 'SIM');
  assert.equal(resp.dados.atendimentos[0].hora, '10:30');

  const c = ctx.apiCompilado({ ano: '2026', mes: '10', eixo: 'UNIDADE' }).dados;
  const sec = c.secoes.find((s) => s.titulo.startsWith('Resposta à solicitação'));
  assert.equal(sec.linhas.find((l) => l.rotulo === 'NO PRAZO').total, 1);
  assert.equal(sec.linhas.find((l) => l.rotulo === '% NO PRAZO — ALTA').total, 1);
  assert.equal(sec.linhas.find((l) => l.rotulo.startsWith('MÉDIA DE DIAS ÚTEIS')).total, 0);
  const motivoSec = c.secoes.find((s) => s.titulo === 'Motivo da solicitação');
  assert.equal(motivoSec.linhas.find((l) => l.rotulo === 'RISCO DE SUICÍDIO').total, 1);
});

test('motivo sem prioridade fica sem prazo até a coordenação definir; tipos com prazo são configuráveis', () => {
  const { ctx, admitir, paciente } = sistemaComAdmissao();
  const triagem = ctx.listar('MOTIVOS_SOLICITACAO').find((m) => m.nome === 'TRIAGEM PSICOLÓGICA');
  const adm = admitir({ tipo_solicitacao: 'EQUIPE', motivo_solicitacao_id: triagem.id, data_solicitacao: '2026-10-19', hora_solicitacao: '09:00' }).dados.admissao;
  assert.equal(adm.resposta_no_prazo, 'SEM PRAZO');
  assert.equal(adm.situacao, 'ATRASADO'); // vem do 1º atendimento (3 dias úteis da admissão), não da solicitação

  const baixa = ctx.listar('PRIORIDADES').find((p) => p.tipo === 'SOLICITAÇÃO' && p.nome === 'BAIXA');
  const r = ctx.apiSalvarMotivo({ ...triagem, prioridade_id: baixa.id });
  assert.equal(r.ok, true, r.erro);
  ctx.novaExecucao();
  const depois = ctx.buscarPorId('ADMISSOES', adm.id);
  assert.equal(depois.prioridade_solicitacao, 'BAIXA');
  assert.equal(depois.prazo_resposta, '2026-10-22'); // BAIXA: 3 dias úteis após 19/10
  assert.equal(depois.resposta_no_prazo, 'EM ANDAMENTO');

  const seg = ctx.listar('PRIORIDADES').find((p) => p.tipo === 'SEGUIMENTO');
  assert.equal(ctx.apiSalvarMotivo({ ...triagem, prioridade_id: seg.id }).ok, false); // prioridade do tipo errado

  ctx.novaExecucao();
  const p = ctx.listar('PARAMETROS').find((x) => x.chave === 'TIPOS_SOLICITACAO_COM_PRAZO');
  assert.equal(ctx.apiSalvarParametro({ id: p.id, valor: 'EQUIPE, INVENTADO' }).ok, false);
  ctx.novaExecucao();
  assert.equal(ctx.apiSalvarParametro({ id: p.id, valor: 'ESPONTÂNEA' }).ok, true);
  ctx.novaExecucao();
  assert.equal(ctx.buscarPorId('ADMISSOES', adm.id).resposta_no_prazo, 'SEM PRAZO'); // EQUIPE saiu da lista
  void paciente;
});

test('autoteste (testarSistema) passa e não mexe no banco real', () => {
  const { ctx, google } = carregarSistema();
  ctx.configurar();
  ctx.novaExecucao();
  const abasAntes = google.planilha.getSheets().map((a) => a.linhas.length).join(',');
  ctx.HtmlService = { createTemplateFromFile: () => ({ evaluate: () => ({ getContent: () => 'Gestão da Psicologia telaAdmissoes' }) }) };
  vm.runInContext('HtmlService = this.HtmlService', ctx);
  const saida = ctx.testarSistema();
  assert.match(saida, /RESULTADO: TUDO OK/, saida);
  assert.equal(google.planilha.getSheets().map((a) => a.linhas.length).join(','), abasAntes);
  assert.equal(google.criadas.length, 2); // planilha de teste + exportação de teste
});

test('gestão: pacientes ativos por unidade, interconsultas pendentes e respondidas', () => {
  const { ctx, admitir, atender, unidade } = sistemaComAdmissao();
  const motivo = (nome) => ctx.listar('MOTIVOS_SOLICITACAO').find((m) => m.nome === nome);
  const adm = admitir({ data_admissao: '2026-10-19', tipo_solicitacao: 'EQUIPE', motivo_solicitacao_id: motivo('RISCO DE SUICÍDIO').id,
    data_solicitacao: '2026-10-20', hora_solicitacao: '08:00' }).dados.admissao;

  // Segundo paciente, sem solicitação, já em acompanhamento.
  ctx.novaExecucao();
  const p2 = ctx.apiSalvarPaciente({ prontuario: '222', nome: 'Segundo Paciente' }).dados;
  ctx.novaExecucao();
  const outra = ctx.listar('UNIDADES').find((u) => u.nome === 'UTI 1');
  const j = ctx.listar('JUSTIFICATIVAS').find((x) => x.nome === 'RISCO DE SUICÍDIO');
  const adm2 = ctx.apiSalvarAdmissao({ paciente_id: p2.id, unidade_id: outra.id, data_admissao: '2026-10-15',
    necessidade_acompanhamento: 'PACIENTE', justificativa_id: j.id }).dados.admissao;
  atender(adm2, { data: '2026-10-16', hora: '09:00' });

  ctx.novaExecucao();
  const g = ctx.apiGestao({});
  assert.equal(g.ok, true, g.erro);
  assert.equal(g.dados.itens.length, 2);
  assert.equal(g.dados.resumo.aguardando_primeiro, 1);
  assert.equal(g.dados.resumo.interconsultas_pendentes, 1);
  // 2º paciente: risco de suicídio = prioridade ALTA, retorno em até 2 dias úteis após sex 16/10 → ter 20/10 (hoje).
  assert.equal(g.dados.resumo.atrasados, 0);
  assert.equal(g.dados.resumo.vencem_hoje, 1);
  const primeiro = g.dados.itens[0];
  assert.equal(primeiro.paciente_nome, 'SEGUNDO PACIENTE'); // o mais urgente vem primeiro
  assert.deepEqual({ ...primeiro.prazos.proximo }, { tipo: 'RETORNO', prazo: '2026-10-20', situacao: 'VENCE HOJE' });
  assert.equal(primeiro.periodicidade, '3x por semana ou mais');
  // 1º paciente: interconsulta alta (1 dia útil) solicitada 20/10 → vence 21/10; hoje 20/10 → falta 1 dia útil.
  const doCm2 = g.dados.itens.find((i) => i.unidade_id === unidade.id);
  assert.equal(doCm2.dias_internado, 1);
  assert.equal(doCm2.prazos.interconsulta.dias_restantes, 1);
  assert.equal(doCm2.prazos.interconsulta.situacao, 'VENCE AMANHÃ');
  // Painel de prazos: cada interconsulta pendente com o próprio prazo, situação e prioridade.
  assert.equal(doCm2.solicitacoes_pendentes.length, 1);
  assert.deepEqual({ ...doCm2.solicitacoes_pendentes[0], id: '' }, { id: '', prazo: '2026-10-21', situacao: 'VENCE AMANHÃ', prioridade: 'ALTA',
    motivo_nome: 'RISCO DE SUICÍDIO', dias_restantes: 1 });
  assert.equal(primeiro.solicitacoes_pendentes.length, 0);
  assert.equal(doCm2.prazos.proximo.tipo, 'INTERCONSULTA');
  ctx.novaExecucao();
  assert.equal(ctx.apiGestao({ unidade_id: outra.id }).dados.itens.length, 1);
  ctx.novaExecucao();
  assert.equal(ctx.apiGestao({ termo: '222' }).dados.itens[0].paciente_nome, 'SEGUNDO PACIENTE');

  ctx.novaExecucao();
  const pend = ctx.apiInterconsultas({ situacao: 'PENDENTES' });
  assert.equal(pend.ok, true, pend.erro);
  assert.equal(pend.dados.itens.length, 1);
  atender(adm, { data: '2026-10-20', hora: '11:00' });
  ctx.novaExecucao();
  const resp = ctx.apiInterconsultas({ situacao: 'RESPONDIDAS' });
  assert.equal(resp.dados.itens.length, 1);
  assert.equal(resp.dados.resumo.no_prazo, 1);
  assert.equal(Number(resp.dados.itens[0].prazos.interconsulta.dias), 0); // respondida no mesmo dia
});

function solicitar(sis, adm, extra = {}) {
  sis.ctx.novaExecucao();
  const motivo = sis.ctx.listar('MOTIVOS_SOLICITACAO').find(m => m.nome === 'RISCO DE SUICÍDIO');
  const r = sis.ctx.apiRegistrarInterconsulta({ admissao_id: adm.id, tipo_solicitacao: 'EQUIPE',
    motivo_solicitacao_id: motivo.id, data_solicitacao: '2026-10-19', hora_solicitacao: '08:00', para_quem: 'PACIENTE', ...extra });
  sis.ctx.novaExecucao();
  return r;
}

test('histórico separa duas interconsultas no prazo do primeiro atendimento anterior ao início do indicador', () => {
  const sis = sistemaComAdmissao();
  const { ctx, admitir, atender } = sis;
  vm.runInContext("hoje = function () { return '2026-10-22'; }; agora = function () { return '2026-10-22 19:00'; }", ctx);
  const adm = admitir({ data_admissao: '2026-10-16' }).dados.admissao;
  const i1 = solicitar(sis, adm, { data_solicitacao: '2026-10-22', hora_solicitacao: '17:50' }).dados.interconsultas[0];
  const i2 = solicitar(sis, adm, { data_solicitacao: '2026-10-22', hora_solicitacao: '18:05' }).dados.interconsultas[1];
  const primeiro = atender(adm, { data: '2026-10-22', hora: '18:10', interconsulta_id: i1.id });
  assert.equal(primeiro.ok, true, primeiro.erro);
  const segundo = atender(adm, { data: '2026-10-22', hora: '18:17', interconsulta_id: i2.id });
  assert.equal(segundo.ok, true, segundo.erro);
  for (const at of segundo.dados.atendimentos) {
    assert.equal(at.no_prazo, 'NÃO'); // campo original preservado
    assert.equal(at.prazo_limite, '2026-10-21');
    assert.equal(at.prazo_acompanhamento.resultado, 'FORA DO ESCOPO');
    assert.equal(at.prazo_acompanhamento.prazo, '');
    assert.equal(at.interconsultas_respondidas.length, 1);
    assert.equal(at.interconsultas_respondidas[0].resposta_no_prazo, 'SIM');
  }
  assert.equal(segundo.dados.atendimentos[0].interconsultas_respondidas[0].id, i2.id);
  assert.equal(segundo.dados.atendimentos[1].interconsultas_respondidas[0].id, i1.id);
  assert.equal(segundo.dados.admissao.primeiro_em_avaliacao, false);
  ctx.apiExcluirInterconsulta(i2.id);
  assert.equal(ctx.apiObterAdmissao(adm.id).dados.atendimentos[0].interconsultas_respondidas.length, 0);
});

test('histórico mantém atraso clínico válido separado da interconsulta respondida no prazo', () => {
  const sis = sistemaComAdmissao();
  const { ctx, admitir, atender } = sis;
  vm.runInContext("hoje = function () { return '2026-11-10'; }; agora = function () { return '2026-11-10 12:00'; }", ctx);
  const adm = admitir({ data_admissao: '2026-11-03' }).dados.admissao;
  const i = solicitar(sis, adm, { data_solicitacao: '2026-11-10', hora_solicitacao: '09:00' }).dados.interconsultas[0];
  const r = atender(adm, { data: '2026-11-10', hora: '10:00', interconsulta_id: i.id });
  assert.equal(r.ok, true, r.erro);
  const at = r.dados.atendimentos[0];
  assert.equal(r.dados.admissao.primeiro_em_avaliacao, true);
  assert.equal(at.prazo_acompanhamento.tipo, 'PRIMEIRO');
  assert.equal(at.prazo_acompanhamento.resultado, 'NÃO');
  assert.equal(at.prazo_acompanhamento.prazo, '2026-11-06');
  assert.equal(at.interconsultas_respondidas[0].resposta_no_prazo, 'SIM');
});

test('seguimento psicológico é aceito como tipo da solicitação e retornos de outubro continuam avaliados', () => {
  const sis = sistemaComAdmissao();
  const { ctx, admitir, atender } = sis;
  assert.ok(ctx.apiInicio().dados.tipos_atendimento.includes('SEGUIMENTO PSICOLÓGICO'));
  const adm = admitir().dados.admissao;
  atender(adm);
  const r = atender(adm, { data: '2026-10-19', tipo_atendimento: 'SEGUIMENTO PSICOLÓGICO' });
  assert.equal(r.ok, true, r.erro);
  const at = r.dados.atendimentos[0];
  assert.equal(at.tipo_atendimento, 'SEGUIMENTO PSICOLÓGICO');
  assert.equal(at.prazo_acompanhamento.tipo, 'RETORNO');
  assert.equal(at.prazo_acompanhamento.resultado, 'NÃO');
  assert.equal(at.interconsultas_respondidas.length, 0);
});

test('histórico respeita vínculos de solicitações antigas e várias respostas vinculadas ao mesmo atendimento', () => {
  const sis = sistemaComAdmissao();
  const { ctx, admitir, atender } = sis;
  const motivo = ctx.listar('MOTIVOS_SOLICITACAO').find(m => m.nome === 'RISCO DE SUICÍDIO');
  const adm = admitir({ tipo_solicitacao: 'EQUIPE', motivo_solicitacao_id: motivo.id,
    data_solicitacao: '2026-10-19', hora_solicitacao: '08:00' }).dados.admissao;
  const i1 = solicitar(sis, adm).dados.interconsultas.find(i => i.origem !== 'LEGADO');
  const i2 = solicitar(sis, adm).dados.interconsultas.find(i => i.id !== i1.id && i.origem !== 'LEGADO');
  const contato = atender(adm, { data: '2026-10-19', hora: '09:00' });
  assert.equal(contato.ok, true, contato.erro);
  const at = contato.dados.atendimentos[0];
  assert.equal(at.interconsultas_respondidas.length, 1);
  assert.equal(at.interconsultas_respondidas[0].id, 'legado_' + adm.id);
  ctx.apiResponderInterconsulta({ id: i1.id, atendimento_id: at.id });
  const r = ctx.apiResponderInterconsulta({ id: i2.id, atendimento_id: at.id });
  assert.equal(r.ok, true, r.erro);
  assert.equal(r.dados.atendimentos[0].interconsultas_respondidas.length, 3);
});

test('justificativa no atendimento: salva dados clínicos pendentes, primeiro atendimento define retorno e preserva histórico ao mudar', () => {
  const sis = sistemaComAdmissao();
  const { ctx, paciente, unidade, atender } = sis;
  const alta = ctx.listar('JUSTIFICATIVAS').find(j => j.nome === 'RISCO DE SUICÍDIO');
  const baixa = ctx.listar('JUSTIFICATIVAS').find(j => j.nome === 'BONS A PARCIAIS RECURSOS DE ENFRENTAMENTO');
  const entrada = ctx.apiSalvarEntradaAdmissao({ paciente_id: paciente.id, unidade_id: unidade.id, data_admissao: '2026-10-09' });
  assert.equal(entrada.ok, true, entrada.erro);
  const adm = entrada.dados.admissao;
  const clinico = ctx.apiSalvarAcompanhamento({ id: adm.id, necessidade_acompanhamento: 'PACIENTE', descricao_demanda: 'COMUNICAÇÃO' });
  assert.equal(clinico.ok, true, clinico.erro);
  assert.equal(clinico.dados.admissao.justificativa_id, '');
  assert.equal(ctx.apiSalvarEntradaAdmissao({ id: adm.id, observacoes: 'Entrada revisada' }).ok, true);
  const primeiro = atender(adm, { justificativa_id: alta.id });
  assert.equal(primeiro.ok, true, primeiro.erro);
  const idPrimeiro = primeiro.dados.atendimentos[0].id;
  assert.equal(primeiro.dados.atendimentos[0].justificativa_id, alta.id);
  assert.equal(primeiro.dados.atendimentos[0].justificativa_nome, alta.nome);
  assert.equal(primeiro.dados.admissao.justificativa_id, alta.id);
  assert.equal(primeiro.dados.admissao.proximo_prazo, '2026-10-16');
  const retorno = atender(adm, { data: '2026-10-19', justificativa_id: baixa.id });
  assert.equal(retorno.ok, true, retorno.erro);
  assert.equal(retorno.dados.admissao.justificativa_id, baixa.id);
  assert.equal(retorno.dados.admissao.proximo_prazo, '2026-10-26');
  assert.equal(retorno.dados.atendimentos.find(a => a.id === idPrimeiro).justificativa_id, alta.id);
  assert.equal(retorno.dados.atendimentos[0].no_prazo, 'NÃO'); // avaliado pelo prazo da justificativa anterior
  const painel = ctx.apiIndicadores({ ano: 2026, mes: 10 });
  assert.equal(painel.ok, true, painel.erro);
  assert.equal(painel.dados.acompanhamento.grupos.find(g => g.nome === alta.nome).resumo.fora_prazo, 1);
});

test('justificativa do atendimento: inválida ou ausente quando necessária não grava nem altera dados', () => {
  const { ctx, admitir, atender } = sistemaComAdmissao();
  const adm = admitir().dados.admissao;
  const antes = JSON.stringify(ctx.buscarPorId('ADMISSOES', adm.id));
  for (const justificativa_id of ['inexistente', '']) {
    const r = atender(adm, { justificativa_id });
    assert.equal(r.ok, false);
    assert.match(r.erro, /justificativa/);
    assert.equal(ctx.listar('ATENDIMENTOS').length, 0);
    assert.equal(JSON.stringify(ctx.buscarPorId('ADMISSOES', adm.id)), antes);
  }
});

test('justificativa retroativa não substitui a do último contato; a do atendimento à família, posterior, substitui (v27)', () => {
  const { ctx, admitir, atender, j } = sistemaComAdmissao();
  const adm = admitir().dados.admissao;
  const alta = ctx.listar('JUSTIFICATIVAS').find(x => x.nome === 'RISCO DE SUICÍDIO');
  assert.equal(atender(adm, { data: '2026-10-19', justificativa_id: j.id }).ok, true);
  const retroativo = atender(adm, { data: '2026-10-14', justificativa_id: alta.id });
  assert.equal(retroativo.ok, true, retroativo.erro);
  assert.equal(retroativo.dados.admissao.justificativa_id, j.id);
  assert.equal(retroativo.dados.atendimentos.find(a => a.data === '2026-10-14').justificativa_id, alta.id);
  const familia = atender(adm, { data: '2026-10-20', publico: 'FAMÍLIA', justificativa_id: alta.id });
  assert.equal(familia.ok, true, familia.erro);
  assert.equal(familia.dados.admissao.justificativa_id, alta.id);
  assert.equal(familia.dados.atendimentos[0].justificativa_id, alta.id);
});

test('dias úteis em interconsulta: feriado, gestão, resposta e compilado compartilham o prazo sem inflar prioridade', () => {
  const sis = sistemaComAdmissao();
  const { ctx, admitir, atender } = sis;
  vm.runInContext("hoje = function () { return '2026-10-30'; }; agora = function () { return '2026-10-30 12:00'; }", ctx);
  const adm = admitir().dados.admissao;
  const pedido = solicitar(sis, adm, { data_solicitacao: '2026-10-30', hora_solicitacao: '10:00' });
  assert.equal(pedido.ok, true, pedido.erro);
  const i = pedido.dados.interconsultas[0];
  // Sexta 30/10, ALTA (1 dia útil): sábado, domingo e o feriado de 02/11 não contam.
  assert.equal(i.prazo_resposta, '2026-11-03');
  assert.equal(i.prazo_dias_uteis, '1');
  assert.equal(i.prazo.dias_restantes, 1);
  assert.equal(ctx.apiGestao({}).dados.itens[0].prazos.interconsulta.dias_restantes, 1);
  vm.runInContext("hoje = function () { return '2026-11-02'; }; agora = function () { return '2026-11-02 12:00'; }", ctx);
  ctx.novaExecucao();
  const feriado = ctx.apiInterconsultas({ situacao: 'PENDENTES' }).dados;
  assert.equal(feriado.resumo.atrasadas, 0);
  assert.equal(feriado.itens[0].prazos.interconsulta.dias_restantes, 1);
  assert.equal(feriado.itens[0].prazos.interconsulta.situacao, 'VENCE AMANHÃ');
  vm.runInContext("hoje = function () { return '2026-11-03'; }; agora = function () { return '2026-11-03 12:00'; }", ctx);
  const contato = atender(adm, { data: '2026-11-03', hora: '09:00' });
  assert.equal(contato.ok, true, contato.erro);
  const resposta = ctx.apiResponderInterconsulta({ id: i.id, atendimento_id: contato.dados.atendimentos[0].id });
  assert.equal(resposta.ok, true, resposta.erro);
  const respondida = resposta.dados.interconsultas[0];
  assert.equal(respondida.prazo_dias_uteis, '1');
  assert.equal(respondida.prazo_resposta, '2026-11-03');
  assert.equal(respondida.resposta_no_prazo, 'SIM');
  assert.equal(respondida.dias_resposta, 1);
  ctx.novaExecucao();
  const painel = ctx.apiIndicadores({ ano: 2026, mes: 10 });
  assert.equal(painel.dados.interconsultas.resumo.percentual, 1);
  const compilado = ctx.apiCompilado({ ano: 2026, mes: 10, eixo: 'UNIDADE' });
  const sec = compilado.dados.secoes.find(s => s.titulo === 'Resposta à solicitação no prazo da prioridade');
  assert.equal(sec.linhas.find(l => l.rotulo.startsWith('MÉDIA DE DIAS ÚTEIS')).total, 1);
});

test('transferência muda localização e filtros atuais, preservando admissão, prazos e unidades históricas', () => {
  const sis = sistemaComAdmissao();
  const { ctx, admitir, atender, unidade } = sis;
  const uti = ctx.listar('UNIDADES').find(u => u.nome === 'UTI 1');
  const adm = admitir({ unidade_id: uti.id }).dados.admissao;
  const anterior = atender(adm);
  assert.equal(anterior.ok, true, anterior.erro);
  const original = JSON.stringify(ctx.buscarPorId('ADMISSOES', adm.id));
  const t = ctx.apiTransferirPaciente({ admissao_id: adm.id, setor_id: unidade.setor_id, unidade_id: unidade.id, data: '2026-10-19', hora: '08:00' });
  assert.equal(t.ok, true, t.erro);
  assert.equal(t.dados.admissao.unidade_id, uti.id);
  assert.equal(t.dados.admissao.unidade_atual_id, unidade.id);
  assert.equal(t.dados.admissao.setor_atual_id, unidade.setor_id);
  assert.equal(t.dados.transferencias[0].origem_unidade_id, uti.id);
  assert.equal(t.dados.transferencias[0].destino_unidade_id, unidade.id);
  assert.equal(JSON.stringify(ctx.buscarPorId('ADMISSOES', adm.id)), original);
  assert.equal(t.dados.atendimentos[0].unidade_id, uti.id);
  ctx.novaExecucao();
  assert.equal(ctx.apiGestao({ unidade_id: uti.id }).dados.itens.length, 0);
  assert.equal(ctx.apiGestao({ setor_id: unidade.setor_id }).dados.itens[0].unidade_id, unidade.id);
  assert.equal(ctx.apiListarAdmissoes({ unidade_id: uti.id }).dados.length, 1);
  const novo = atender(adm, { data: '2026-10-20' });
  assert.equal(novo.ok, true, novo.erro);
  assert.equal(novo.dados.atendimentos[0].unidade_id, unidade.id);
  assert.equal(novo.dados.atendimentos[0].unidade_nome, unidade.nome);
  const c = ctx.apiCompilado({ ano: 2026, mes: 10, eixo: 'UNIDADE' });
  assert.equal(c.ok, true, c.erro);
  const sec = c.dados.secoes.find(s => s.titulo === 'Atendimentos');
  const linha = sec.linhas.find(l => l.rotulo === 'PACIENTE (atendimentos)');
  const pos = nome => c.dados.colunas.findIndex(u => u.nome === nome);
  assert.equal(linha.valores[pos(uti.nome)], 1);
  assert.equal(linha.valores[pos(unidade.nome)], 1);
});

test('localização por data/hora e unidade informada no atendimento não transferem o paciente', () => {
  const sis = sistemaComAdmissao();
  const { ctx, admitir, atender, unidade } = sis;
  const destino = ctx.listar('UNIDADES').find(u => u.nome === 'UTI 1');
  const adm = admitir().dados.admissao;
  assert.equal(ctx.apiTransferirPaciente({ admissao_id: adm.id, unidade_id: destino.id, data: '2026-10-19', hora: '10:00' }).ok, true);
  const antes = atender(adm, { data: '2026-10-19', hora: '09:00' });
  assert.equal(antes.ok, true, antes.erro);
  assert.equal(ctx.listar('ATENDIMENTOS').at(-1).unidade_id, unidade.id);
  const depois = atender(adm, { data: '2026-10-19', hora: '11:00' });
  assert.equal(depois.ok, true, depois.erro);
  assert.equal(ctx.listar('ATENDIMENTOS').at(-1).unidade_id, destino.id);
  const foraDaUnidade = atender(adm, { data: '2026-10-20', unidade_id: unidade.id });
  assert.equal(foraDaUnidade.ok, true, foraDaUnidade.erro);
  assert.equal(ctx.listar('ATENDIMENTOS').at(-1).unidade_id, unidade.id);
  assert.equal(foraDaUnidade.dados.admissao.unidade_atual_id, destino.id);
  assert.equal(atender(adm, { unidade_id: 'inexistente' }).ok, false);
});

test('transferências validam destino, ordem, acesso e saída hospitalar; alta psicológica mantém movimentação', () => {
  const sis = sistemaComAdmissao();
  const { ctx, google, admitir, unidade, desfecho } = sis;
  const adm = admitir().dados.admissao;
  const destino = ctx.listar('UNIDADES').find(u => u.nome === 'UTI 1');
  const base = { admissao_id: adm.id, unidade_id: destino.id, data: '2026-10-19', hora: '10:00' };
  for (const extra of [{ unidade_id: unidade.id }, { unidade_id: 'inválida' }, { data: '2026-10-08' },
    { data: '2026-10-21' }, { hora: '' }, { setor_id: unidade.setor_id }]) {
    assert.equal(ctx.apiTransferirPaciente({ ...base, ...extra }).ok, false, JSON.stringify(extra));
  }
  assert.equal(ctx.listar('TRANSFERENCIAS').length, 0);
  assert.equal(ctx.apiTransferirPaciente(base).ok, true);
  assert.equal(ctx.apiTransferirPaciente({ ...base, unidade_id: unidade.id, hora: '09:00' }).ok, false);
  assert.equal(ctx.apiSalvarDesfechoAdmissao({ id: adm.id, desfecho_id: desfecho('ALTA PSICOLÓGICA').id, data_desfecho: '2026-10-19' }).ok, true);
  assert.equal(ctx.apiTransferirPaciente({ ...base, unidade_id: unidade.id, hora: '11:00' }).ok, true);
  assert.equal(ctx.apiSalvarDesfechoAdmissao({ id: adm.id, desfecho_id: desfecho('ALTA').id, data_desfecho: '2026-10-20' }).ok, true);
  assert.equal(ctx.apiTransferirPaciente({ ...base, data: '2026-10-20' }).ok, false);
  google.sessao.email = 'semacesso@exemplo.com';
  assert.equal(ctx.apiTransferirPaciente(base).ok, false);
});

test('atividades, solicitações e novos desfechos usam a unidade na data do evento após transferência', () => {
  const sis = sistemaComAdmissao();
  const { ctx, admitir, desfecho } = sis;
  const adm = admitir().dados.admissao;
  const destino = ctx.listar('UNIDADES').find(u => u.nome === 'UTI 1');
  ctx.apiTransferirPaciente({ admissao_id: adm.id, unidade_id: destino.id, data: '2026-10-19', hora: '10:00' });
  const solicitacao = solicitar(sis, adm, { data_solicitacao: '2026-10-20' });
  assert.equal(solicitacao.ok, true, solicitacao.erro);
  assert.equal(solicitacao.dados.interconsultas[0].unidade_id, destino.id);
  const atividade = ctx.apiRegistrarAtividade({ admissao_id: adm.id, data: '2026-10-20', tipo: 'DISCUSSÃO DE CASO' });
  assert.equal(atividade.ok, true, atividade.erro);
  assert.equal(atividade.dados.atividades[0].unidade_id, destino.id);
  const saida = ctx.apiSalvarDesfechoAdmissao({ id: adm.id, desfecho_id: desfecho('ALTA').id, data_desfecho: '2026-10-20' });
  assert.equal(saida.ok, true, saida.erro);
  assert.equal(saida.dados.desfechos[0].unidade_id, destino.id);
  assert.equal(saida.dados.admissao.unidade_id, adm.unidade_id);
});

test('banco existente sem histórico mantém unidade original e nova internação não herda transferências', () => {
  const sis = sistemaComAdmissao();
  const { ctx, google, admitir, unidade, desfecho } = sis;
  const adm = admitir().dados.admissao;
  google.planilha.deleteSheet(google.planilha.getSheetByName('TRANSFERENCIAS'));
  ctx.novaExecucao();
  const det = ctx.apiObterAdmissao(adm.id);
  assert.equal(det.ok, true, det.erro);
  assert.equal(det.dados.transferencias.length, 0);
  assert.equal(det.dados.admissao.unidade_atual_id, unidade.id);
  const destino = ctx.listar('UNIDADES').find(u => u.nome === 'UTI 1');
  ctx.apiTransferirPaciente({ admissao_id: adm.id, unidade_id: destino.id, data: '2026-10-19', hora: '10:00' });
  ctx.apiSalvarDesfechoAdmissao({ id: adm.id, desfecho_id: desfecho('ALTA').id, data_desfecho: '2026-10-20' });
  const nova = admitir({ data_admissao: '2026-10-20' });
  assert.equal(nova.ok, true, nova.erro);
  assert.equal(nova.dados.transferencias.length, 0);
  assert.equal(nova.dados.admissao.unidade_atual_id, unidade.id);
  assert.equal(ctx.apiObterAdmissao(adm.id).dados.admissao.unidade_atual_id, destino.id);
});

test('indicadores: API autentica, valida filtros, exclui interconsultas apagadas e respeita início oficial', () => {
  const sis = sistemaComAdmissao();
  const { ctx, google, admitir } = sis;
  const adm = admitir().dados.admissao;
  const i = solicitar(sis, adm).dados.interconsultas[0];
  const filtros = { ano: 2026, mes: 10 };
  const r = ctx.apiIndicadores(filtros);
  assert.equal(r.ok, true, r.erro);
  assert.equal(r.dados.inicio_primeiro, '2026-11-03');
  assert.equal(r.dados.primeiro.resumo.fora_escopo, 1);
  assert.equal(r.dados.primeiro.resumo.percentual, null);
  assert.equal(r.dados.interconsultas.resumo.total, 1);
  assert.equal(ctx.apiIndicadores({ ...filtros, unidade_id: 'inexistente' }).ok, false);
  assert.equal(ctx.apiIndicadores({ ...filtros, mes: 13 }).ok, false);
  assert.equal(ctx.apiIndicadores({ ...filtros, ano: 2026.5 }).ok, false);
  const excluido = ctx.apiExcluirInterconsulta(i.id);
  assert.equal(excluido.ok, true, excluido.erro);
  ctx.novaExecucao();
  assert.equal(ctx.apiIndicadores(filtros).dados.interconsultas.resumo.total, 0);
  google.sessao.email = 'semacesso@exemplo.com';
  assert.equal(ctx.apiIndicadores(filtros).ok, false);
});

test('interconsultas: duas solicitações na mesma admissão conservam prazos e respostas independentes', () => {
  const sis = sistemaComAdmissao();
  const { ctx, admitir, atender } = sis;
  const adm = admitir().dados.admissao;
  assert.equal(atender(adm).ok, true); // atendimento anterior à solicitação não responde a ela
  const primeira = solicitar(sis, adm);
  assert.equal(primeira.ok, true, primeira.erro);
  const i1 = primeira.dados.interconsultas[0];
  const moderada = ctx.listar('MOTIVOS_SOLICITACAO').find(m => m.nome === 'CUIDADOS PALIATIVOS');
  const segunda = solicitar(sis, adm, { motivo_solicitacao_id: moderada.id, data_solicitacao: '2026-10-20', hora_solicitacao: '09:00' });
  assert.equal(segunda.ok, true, segunda.erro);
  const i2 = segunda.dados.interconsultas.find(i => i.id !== i1.id);
  assert.equal(i1.prazo_resposta, '2026-10-20'); // ALTA: 1 dia útil após 19/10
  assert.equal(i2.prazo_resposta, '2026-10-22'); // MODERADA: 2 dias úteis após 20/10
  assert.equal(ctx.apiGestao({}).dados.resumo.interconsultas_pendentes, 2);
  assert.equal(ctx.apiInterconsultas({ situacao: 'PENDENTES' }).dados.itens.length, 2);
  const resposta = atender(adm, { data: '2026-10-20', hora: '10:00', interconsulta_id: i2.id });
  assert.equal(resposta.ok, true, resposta.erro);
  assert.equal(resposta.dados.interconsultas.find(i => i.id === i1.id).momento_resposta, '');
  const respondida = resposta.dados.interconsultas.find(i => i.id === i2.id);
  assert.equal(respondida.dias_resposta, 0);
  assert.equal(respondida.resposta_no_prazo, 'SIM');
  assert.equal(ctx.apiInterconsultas({ situacao: 'RESPONDIDAS' }).dados.itens.length, 1);
  assert.equal(ctx.apiGestao({}).dados.resumo.interconsultas_pendentes, 1);
  // O prazo vale até o fim do dia: às 11:00 do dia do vencimento ainda está no prazo.
  const tarde = atender(adm, { data: '2026-10-20', hora: '11:00', interconsulta_id: i1.id });
  assert.equal(tarde.ok, true, tarde.erro);
  assert.equal(tarde.dados.interconsultas.find(i => i.id === i1.id).resposta_no_prazo, 'SIM');
  assert.equal(tarde.dados.interconsultas.find(i => i.id === i1.id).dias_resposta, 1);
  const terceiro = solicitar(sis, adm, { data_solicitacao: '2026-10-20', hora_solicitacao: '11:30' });
  assert.equal(terceiro.dados.interconsultas.length, 3);
  assert.equal(terceiro.dados.interconsultas[2].momento_resposta, '');
  assert.equal(terceiro.dados.interconsultas[2].prazo_resposta, '2026-10-21');
});

test('interconsultas: vínculo explícito valida admissão, horário, público e exclusão reabre a solicitação', () => {
  const sis = sistemaComAdmissao();
  const { ctx, admitir, atender } = sis;
  const adm = admitir().dados.admissao;
  const i = solicitar(sis, adm).dados.interconsultas[0];
  const anterior = atender(adm, { interconsulta_id: i.id });
  assert.equal(anterior.ok, false);
  assert.match(anterior.erro, /antes da solicitação/);
  const rotina = atender(adm, { data: '2026-10-19', hora: '09:00' });
  assert.equal(rotina.dados.interconsultas[0].momento_resposta, '');
  const at = rotina.dados.atendimentos[0];
  const errada = ctx.validarRespostaInterconsulta_;
  assert.throws(() => errada(i.id, { ...at, admissao_id: 'outra' }), /não pertence/);
  assert.throws(() => errada(i.id, { ...at, publico: '' }), /sem público/);
  // Desde a v27 o atendimento à família também responde à solicitação.
  assert.equal(ctx.validarRespostaInterconsulta_(i.id, { ...at, publico: 'FAMÍLIA' }).id, i.id);
  const resposta = ctx.apiResponderInterconsulta({ id: i.id, atendimento_id: at.id });
  assert.equal(resposta.ok, true, resposta.erro);
  assert.equal(resposta.dados.interconsultas[0].momento_resposta, '2026-10-19 09:00');
  assert.equal(ctx.apiResponderInterconsulta({ id: i.id, atendimento_id: at.id }).ok, false);
  const removido = ctx.apiExcluirAtendimento(at.id);
  assert.equal(removido.ok, true, removido.erro);
  assert.equal(removido.dados.interconsultas[0].pendente, true);
});

test('interconsultas: aceita nova solicitação após alta psicológica e bloqueia depois da saída hospitalar', () => {
  const sis = sistemaComAdmissao();
  const { ctx, admitir, desfecho } = sis;
  const adm = admitir({ desfecho_id: desfecho('ALTA PSICOLÓGICA').id, data_desfecho: '2026-10-18' }).dados.admissao;
  const pedido = solicitar(sis, adm);
  assert.equal(pedido.ok, true, pedido.erro);
  assert.equal(pedido.dados.interconsultas[0].pendente, true);
  assert.equal(ctx.apiGestao({}).dados.itens[0].prazos.interconsulta.estado, 'PENDENTE');
  assert.equal(ctx.apiGestao({}).dados.resumo.interconsultas_pendentes, 1);
  const saidaAntes = ctx.apiSalvarDesfechoAdmissao({ id: adm.id, desfecho_id: desfecho('ALTA').id, data_desfecho: '2026-10-18' });
  assert.equal(saidaAntes.ok, false);
  assert.match(saidaAntes.erro, /antes de uma interconsulta/);
  const saida = ctx.apiSalvarDesfechoAdmissao({ id: adm.id, desfecho_id: desfecho('ALTA').id, data_desfecho: '2026-10-20' });
  assert.equal(saida.ok, true, saida.erro);
  assert.equal(ctx.apiInterconsultas({ situacao: 'PENDENTES' }).dados.itens.length, 0);
  assert.equal(ctx.apiInterconsultas({ situacao: 'RESPONDIDAS' }).dados.itens.length, 0);
  assert.equal(solicitar(sis, adm).ok, false);
});

test('interconsultas: migração de banco antigo é aditiva, idempotente e preserva resposta histórica', () => {
  const sis = sistemaComAdmissao();
  const { ctx, google, admitir, atender } = sis;
  const motivo = ctx.listar('MOTIVOS_SOLICITACAO').find(m => m.nome === 'RISCO DE SUICÍDIO');
  const adm = admitir({ tipo_solicitacao: 'EQUIPE', motivo_solicitacao_id: motivo.id,
    data_solicitacao: '2026-10-14', hora_solicitacao: '08:00' }).dados.admissao;
  atender(adm);
  google.planilha.deleteSheet(google.planilha.getSheetByName('INTERCONSULTAS'));
  ctx.novaExecucao();
  const antes = JSON.stringify(ctx.listar('ADMISSOES'));
  const primeira = ctx.apiObterAdmissao(adm.id);
  assert.equal(primeira.ok, true, primeira.erro);
  assert.equal(primeira.dados.interconsultas[0].momento_resposta, '2026-10-14 10:00');
  assert.equal(primeira.dados.interconsultas[0].resposta_no_prazo, 'SIM');
  for (let n = 0; n < 3; n++) { ctx.novaExecucao(); ctx.apiObterAdmissao(adm.id); }
  assert.equal(ctx.listar('INTERCONSULTAS').length, 1);
  assert.equal(JSON.stringify(ctx.listar('ADMISSOES')), antes);
  solicitar(sis, adm);
  assert.equal(ctx.apiObterAdmissao(adm.id).dados.interconsultas.length, 2);
});

test('interconsultas: prioridade é preservada por solicitação e compilado usa mês da solicitação', () => {
  const sis = sistemaComAdmissao();
  const { ctx, admitir } = sis;
  vm.runInContext("hoje = function () { return '2026-10-21'; }; agora = function () { return '2026-10-21 12:00'; }", ctx);
  const adm = admitir({ data_admissao: '2026-09-01' }).dados.admissao;
  const primeira = solicitar(sis, adm).dados.interconsultas[0];
  assert.equal(primeira.prazo_resposta, '2026-10-20');
  const p = ctx.listar('PRIORIDADES').find(p => p.tipo === 'SOLICITAÇÃO' && p.nome === 'ALTA');
  ctx.apiSalvarPrioridade({ ...p, prazo: '2' });
  const segunda = solicitar(sis, adm).dados.interconsultas[1];
  assert.equal(ctx.apiObterAdmissao(adm.id).dados.interconsultas[0].prazo_resposta, primeira.prazo_resposta);
  assert.equal(segunda.prazo_resposta, '2026-10-21');
  const c = ctx.apiCompilado({ ano: 2026, mes: 10, eixo: 'UNIDADE' });
  assert.equal(c.ok, true, c.erro);
  const sec = t => c.dados.secoes.find(s => s.titulo.startsWith(t));
  assert.equal(sec('Admissões').linhas[0].total, 0);
  assert.equal(sec('Tipo de solicitação').linhas.find(l => l.rotulo === 'EQUIPE').total, 2);
  assert.equal(sec('Prioridade da solicitação').linhas.find(l => l.rotulo === 'ALTA').total, 2);
  const resposta = sec('Resposta à solicitação');
  assert.equal(resposta.linhas.find(l => l.rotulo === 'FORA DO PRAZO').total, 1);
});

test('interconsultas: valida datas, motivo e familiar sem gravar solicitação inválida', () => {
  const sis = sistemaComAdmissao();
  const { ctx, admitir } = sis;
  const adm = admitir().dados.admissao;
  for (const extra of [{ data_solicitacao: '2026-10-08' }, { data_solicitacao: '2026-10-21' },
    { hora_solicitacao: '' }, { motivo_solicitacao_id: 'inexistente' }, { para_quem: 'FAMILIAR' }]) {
    assert.equal(solicitar(sis, adm, extra).ok, false);
  }
  assert.equal(ctx.listar('INTERCONSULTAS').length, 0);
  const familiar = solicitar(sis, adm, { para_quem: 'FAMILIAR', familiar_nome: 'Pessoa Teste' });
  assert.equal(familiar.ok, true, familiar.erro);
  assert.equal(familiar.dados.interconsultas[0].familiar_nome, 'PESSOA TESTE');
});

test('interconsultas: sem prazo continua pendente até resposta e fica fora do percentual de pontualidade', () => {
  const sis = sistemaComAdmissao();
  const { ctx, admitir, atender } = sis;
  const adm = admitir().dados.admissao;
  const motivo = ctx.listar('MOTIVOS_SOLICITACAO').find(m => m.nome === 'TRIAGEM PSICOLÓGICA');
  const pedido = solicitar(sis, adm, { motivo_solicitacao_id: motivo.id });
  assert.equal(pedido.ok, true, pedido.erro);
  const i = pedido.dados.interconsultas[0];
  assert.equal(i.resposta_no_prazo, 'SEM PRAZO');
  assert.equal(ctx.apiInterconsultas({ situacao: 'PENDENTES' }).dados.resumo.pendentes, 1);
  const r = atender(adm, { data: '2026-10-19', interconsulta_id: i.id });
  assert.equal(r.ok, true, r.erro);
  const resumo = ctx.apiInterconsultas({ situacao: 'RESPONDIDAS' }).dados.resumo;
  assert.equal(resumo.respondidas, 1);
  assert.equal(resumo.respondidas_com_prazo, 0);
  assert.equal(resumo.no_prazo, 0);
});

test('pacientes: sexo e nascimento são salvos, retornam na busca e são preservados quando omitidos', () => {
  const { ctx } = sistemaComAdmissao();
  const r = ctx.apiSalvarPaciente({ prontuario: '987654', nome: 'Paciente Teste', sexo: 'feminino', data_nascimento: '29/02/2000' });
  assert.equal(r.ok, true, r.erro);
  assert.equal(r.dados.sexo, 'FEMININO');
  assert.equal(r.dados.data_nascimento, '2000-02-29');
  ctx.novaExecucao();
  const editado = ctx.apiSalvarPaciente({ id: r.dados.id, prontuario: '987654', nome: 'Nome Corrigido' });
  assert.equal(editado.ok, true, editado.erro);
  assert.equal(editado.dados.sexo, 'FEMININO');
  assert.equal(editado.dados.data_nascimento, '2000-02-29');
  ctx.novaExecucao();
  const listado = ctx.apiListarPacientes({ termo: '987654' }).dados.pacientes[0];
  assert.equal(listado.data_nascimento, '2000-02-29');
  assert.equal(ctx.apiBuscarPacientes('987654').dados[0].sexo, 'FEMININO');
  const limpo = ctx.apiSalvarPaciente({ ...listado, sexo: '', data_nascimento: '' });
  assert.equal(limpo.ok, true, limpo.erro);
  assert.equal(limpo.dados.sexo, '');
  assert.equal(limpo.dados.data_nascimento, '');
});

test('pacientes: rejeita nascimento inválido ou futuro e sexo desconhecido, aceita recém-nascido', () => {
  const { ctx } = sistemaComAdmissao();
  for (const data of ['2001-02-29', '2026-13-01', '2026-10-21', '2000-01-01lixo']) {
    const r = ctx.apiSalvarPaciente({ prontuario: '987654', nome: 'Teste', data_nascimento: data });
    assert.equal(r.ok, false, data);
    assert.match(r.erro, /nascimento/);
  }
  assert.equal(ctx.apiSalvarPaciente({ prontuario: '987654', nome: 'Teste', sexo: 'inválido' }).ok, false);
  assert.equal(ctx.apiBuscarPacientes('987654').dados.length, 0);
  const r = ctx.apiSalvarPaciente({ prontuario: '987654', nome: 'Teste', sexo: 'MASCULINO', data_nascimento: ctx.hoje() });
  assert.equal(r.ok, true, r.erro);
});

test('pacientes: banco antigo recebe colunas ao final sem alterar registros, IDs ou datas existentes', () => {
  const { ctx, google } = carregarSistema();
  ctx.configurar();
  const aba = google.planilha.getSheetByName('PACIENTES');
  const original = ['paciente-antigo', '12345', 'PACIENTE ANTIGO', '2026-01-01T12:00:00Z', '2026-02-01T12:00:00Z'];
  aba.linhas = [['id', 'prontuario', 'nome', 'criado_em', 'atualizado_em'], original.slice()];
  for (let n = 0; n < 2; n++) {
    ctx.novaExecucao();
    const r = ctx.apiListarPacientes({});
    assert.equal(r.ok, true, r.erro);
    assert.equal(r.dados.pacientes[0].sexo, '');
    assert.equal(r.dados.pacientes[0].data_nascimento, '');
    assert.deepEqual(aba.linhas[1].slice(0, 5), original);
    assert.deepEqual(aba.linhas[0].slice(5), ['sexo', 'data_nascimento']);
  }
  const r = ctx.apiSalvarPaciente({ id: original[0], prontuario: '12345', nome: original[2], sexo: 'INTERSEXO', data_nascimento: '2000-01-01' });
  assert.equal(r.ok, true, r.erro);
  assert.equal(aba.linhas[1][0], original[0]);
  assert.equal(aba.linhas[1][3], original[3]);
  assert.equal(aba.linhas[1][5], 'INTERSEXO');
  assert.equal(aba.linhas[1][6], '2000-01-01');
});

test('interconsulta é sempre da equipe, inclusive quando o cliente omite ou envia outro tipo', () => {
  const sis = sistemaComAdmissao();
  const adm = sis.admitir().dados.admissao;
  for (const tipo_solicitacao of [undefined, 'BUSCA ATIVA', 'ESPONTÂNEA']) {
    const r = solicitar(sis, adm, { tipo_solicitacao });
    assert.equal(r.ok, true, r.erro);
    const i = r.dados.interconsultas.at(-1);
    assert.equal(i.tipo_solicitacao, 'EQUIPE');
    assert.equal(i.prazo_resposta, '2026-10-20');
  }
});

test('atendimentos: ativos e inativos consideram qualquer desfecho vigente, inclusive saída hospitalar', () => {
  for (const nome of ['ALTA', 'ÓBITO', 'TRANSFERÊNCIA', 'SEM CONDIÇÕES CLÍNICAS E/OU SOCIAIS', 'ALTA PSICOLÓGICA', 'RECUSA']) {
    const sis = sistemaComAdmissao();
    const { ctx, admitir, desfecho } = sis;
    const adm = admitir().dados.admissao;
    assert.equal(ctx.apiGestao({ status_atendimento: 'ATIVOS' }).dados.itens.length, 1);
    const salvo = ctx.apiSalvarDesfechoAdmissao({ id: adm.id, desfecho_id: desfecho(nome).id, data_desfecho: '2026-10-18' });
    assert.equal(salvo.ok, true, salvo.erro);
    if (desfecho(nome).encerra_admissao !== 'SIM') assert.equal(solicitar(sis, adm).ok, true);
    assert.equal(ctx.apiGestao({ status_atendimento: 'ATIVOS' }).dados.itens.length, 0, nome);
    assert.equal(ctx.apiGestao({ status_atendimento: 'INATIVOS' }).dados.itens[0].id, adm.id, nome);
    assert.equal(ctx.apiGestao({ status_atendimento: 'TODOS' }).dados.itens.length, 1, nome);
    assert.equal(ctx.apiGestao({ status_atendimento: 'INATIVOS', unidade_id: 'outra' }).dados.itens.length, 0);
    if (desfecho(nome).encerra_admissao !== 'SIM') {
      const retomada = ctx.apiRetomarAcompanhamento({ id: adm.id, data: '2026-10-20' });
      assert.equal(retomada.ok, true, retomada.erro);
      assert.equal(ctx.apiGestao({ status_atendimento: 'ATIVOS' }).dados.itens.length, 1);
      assert.equal(ctx.apiGestao({ status_atendimento: 'INATIVOS' }).dados.itens.length, 0);
    }
  }
});

test('atendimentos: tipo de situação é obrigatório, persiste e exige vínculo somente para interconsulta', () => {
  const sis = sistemaComAdmissao();
  const { ctx, admitir, atender } = sis;
  const adm = admitir().dados.admissao;
  const i = solicitar(sis, adm).dados.interconsultas[0];
  for (const extra of [{ tipo_atendimento: '' }, { tipo_atendimento: 'INVENTADO' }, { tipo_atendimento: 'INTERCONSULTA' },
    { tipo_atendimento: 'BUSCA ATIVA', interconsulta_id: i.id }, { tipo_atendimento: 'ESPONTÂNEA', interconsulta_id: i.id },
    { tipo_atendimento: 'EQUIPE', interconsulta_id: i.id }]) {
    const r = atender(adm, extra);
    assert.equal(r.ok, false, JSON.stringify(extra));
  }
  assert.equal(ctx.listar('ATENDIMENTOS').length, 0);
  // EQUIPE (pedido da equipe sem interconsulta vinculada) é aceito ao lado de INTERCONSULTA.
  for (const tipo_atendimento of ['BUSCA ATIVA', 'ESPONTÂNEA', 'EQUIPE']) {
    const r = atender(adm, { tipo_atendimento });
    assert.equal(r.ok, true, r.erro);
    assert.equal(ctx.listar('ATENDIMENTOS').at(-1).tipo_atendimento, tipo_atendimento);
  }
  const r = atender(adm, { data: '2026-10-19', tipo_atendimento: 'INTERCONSULTA', interconsulta_id: i.id });
  assert.equal(r.ok, true, r.erro);
  assert.equal(ctx.listar('ATENDIMENTOS').at(-1).tipo_atendimento, 'INTERCONSULTA');
  assert.equal(r.dados.interconsultas[0].momento_resposta, '2026-10-19 10:00');
});

test('atendimentos: acrescenta tipo no banco antigo sem inventar situação para registros históricos', () => {
  const sis = sistemaComAdmissao();
  const { ctx, google, admitir, atender } = sis;
  const adm = admitir().dados.admissao;
  atender(adm);
  const aba = google.planilha.getSheetByName('ATENDIMENTOS');
  aba.linhas.forEach(l => l.pop());
  const original = aba.linhas[1].slice();
  ctx.novaExecucao();
  const l = ctx.listar('ATENDIMENTOS');
  assert.equal(l[0].tipo_atendimento, '');
  assert.deepEqual(aba.linhas[1], original);
  assert.equal(aba.linhas[0].at(-1), 'tipo_atendimento');
  const r = atender(adm, { tipo_atendimento: 'ESPONTÂNEA' });
  assert.equal(r.ok, true, r.erro);
  assert.equal(ctx.listar('ATENDIMENTOS').at(-1).tipo_atendimento, 'ESPONTÂNEA');
});

test('excluir interconsulta remove só a solicitação escolhida dos prazos e indicadores', () => {
  const sis = sistemaComAdmissao();
  const { ctx, admitir, atender } = sis;
  const adm = admitir().dados.admissao;
  const i1 = solicitar(sis, adm).dados.interconsultas[0];
  const i2 = solicitar(sis, adm).dados.interconsultas[1];
  const atendimento = atender(adm, { data: '2026-10-19', interconsulta_id: i1.id });
  assert.equal(atendimento.ok, true, atendimento.erro);
  const antes = JSON.stringify(ctx.listar('ATENDIMENTOS'));
  const removida = ctx.apiExcluirInterconsulta(i1.id);
  assert.equal(removida.ok, true, removida.erro);
  assert.equal(removida.dados.interconsultas.length, 1);
  assert.equal(removida.dados.interconsultas[0].id, i2.id);
  assert.equal(JSON.stringify(ctx.listar('ATENDIMENTOS')), antes);
  ctx.novaExecucao();
  assert.equal(ctx.apiInterconsultas({ situacao: 'TODAS' }).dados.itens.length, 1);
  const compilado = ctx.apiCompilado({ ano: 2026, mes: 10, eixo: 'UNIDADE' });
  assert.equal(compilado.dados.secoes.find(s => s.titulo === 'Tipo de solicitação').linhas.find(l => l.rotulo === 'EQUIPE').total, 1);
  const ultima = ctx.apiExcluirInterconsulta(i2.id);
  assert.equal(ultima.ok, true, ultima.erro);
  assert.equal(ultima.dados.interconsultas.length, 0);
  assert.equal(ctx.apiGestao({}).dados.resumo.interconsultas_pendentes, 0);
  assert.equal(ctx.apiExcluirInterconsulta(i2.id).ok, false);
  assert.equal(ctx.apiResponderInterconsulta({ id: i1.id, atendimento_id: atendimento.dados.atendimentos[0].id }).ok, false);
});

test('exclusão de interconsulta antiga não é desfeita pela migração e preserva a admissão', () => {
  const sis = sistemaComAdmissao();
  const { ctx, google, admitir } = sis;
  const motivo = ctx.listar('MOTIVOS_SOLICITACAO').find(m => m.nome === 'RISCO DE SUICÍDIO');
  const adm = admitir({ tipo_solicitacao: 'EQUIPE', motivo_solicitacao_id: motivo.id, data_solicitacao: '2026-10-19', hora_solicitacao: '08:00' }).dados.admissao;
  const aba = google.planilha.getSheetByName('INTERCONSULTAS');
  aba.linhas.forEach(l => { l.pop(); l.pop(); }); // banco anterior sem os campos de exclusão
  ctx.novaExecucao();
  const antes = JSON.stringify(ctx.listar('ADMISSOES'));
  const r = ctx.apiExcluirInterconsulta('legado_' + adm.id);
  assert.equal(r.ok, true, r.erro);
  assert.equal(JSON.stringify(ctx.listar('ADMISSOES')), antes);
  for (let n = 0; n < 3; n++) {
    ctx.novaExecucao();
    assert.equal(ctx.apiObterAdmissao(adm.id).dados.interconsultas.length, 0);
  }
  assert.equal(ctx.listar('INTERCONSULTAS').length, 1);
  assert.ok(ctx.listar('INTERCONSULTAS')[0].excluido_em);
  assert.equal(ctx.listar('INTERCONSULTAS')[0].excluido_por, ctx.usuarioAtual().id);
});

test('exclusão de interconsulta exige autor ou coordenação e bloqueia usuário sem acesso', () => {
  const sis = sistemaComAdmissao();
  const { ctx, google, admitir } = sis;
  const adm = admitir().dados.admissao;
  const coord = google.sessao.email;
  for (const email of ['autor@exemplo.com', 'outro@exemplo.com']) {
    ctx.inserir('PROFISSIONAIS', { nome: email, email, categoria: 'PROFISSIONAL DA EMPRESA', perfil: 'PROFISSIONAL', ativo: 'SIM' });
  }
  google.sessao.email = 'autor@exemplo.com';
  const i1 = solicitar(sis, adm).dados.interconsultas[0];
  const i2 = solicitar(sis, adm).dados.interconsultas[1];
  google.sessao.email = 'outro@exemplo.com';
  const negado = ctx.apiExcluirInterconsulta(i1.id);
  assert.equal(negado.ok, false);
  assert.match(negado.erro, /quem registrou ou a coordenação/);
  google.sessao.email = 'semacesso@exemplo.com';
  assert.equal(ctx.apiExcluirInterconsulta(i1.id).ok, false);
  google.sessao.email = 'autor@exemplo.com';
  assert.equal(ctx.apiExcluirInterconsulta(i1.id).ok, true);
  google.sessao.email = coord;
  assert.equal(ctx.apiExcluirInterconsulta(i2.id).ok, true);
});

test('leitura pela API: uma consulta para todas as abas, com o mesmo resultado da leitura aba por aba', () => {
  const { ctx, admitir, atender } = sistemaComAdmissao();
  const adm = admitir().dados.admissao;
  atender(adm, { publico: 'FAMÍLIA', quantidade: 2, paciente_impossibilitado: 'SIM' });
  const original = vm.runInContext('Sheets.Spreadsheets.Values.batchGet', ctx);
  let consultas = 0;
  ctx.contarConsulta = (id, op) => { consultas++; return original(id, op); };
  vm.runInContext('Sheets.Spreadsheets.Values.batchGet = contarConsulta', ctx);

  ctx.novaExecucao();
  assert.equal(ctx.apiGestao({}).ok, true);
  assert.equal(consultas, 1);
  assert.equal(vm.runInContext('_modoLeitura', ctx), 'API');

  const tudo = () => JSON.stringify(Object.keys(ctx.TABELAS).map((t) => ctx.listar(t)));
  ctx.novaExecucao();
  const pelaApi = tudo();
  vm.runInContext('_forcarLeituraPorAba = true', ctx);
  ctx.novaExecucao();
  const porAba = tudo();
  assert.equal(vm.runInContext('_modoLeitura', ctx), 'ABAS');
  assert.equal(pelaApi, porAba);
});

test('leitura pela API: se a API falhar, o sistema lê aba por aba e continua funcionando', () => {
  const { ctx, admitir } = sistemaComAdmissao();
  admitir();
  ctx.falhas = 0;
  vm.runInContext("Sheets.Spreadsheets.Values.batchGet = function () { falhas++; throw new Error('API desativada'); }", ctx);
  ctx.novaExecucao();
  const r = ctx.apiGestao({});
  assert.equal(r.ok, true, r.erro);
  assert.equal(vm.runInContext('falhas', ctx), 1); // tenta a API uma vez só por execução
  assert.equal(r.dados.itens.length, 1);
  assert.equal(vm.runInContext('_modoLeitura', ctx), 'ABAS');
});

test('leitura pela API: data que a planilha converteu em número de série volta como AAAA-MM-DD', () => {
  const { ctx, google, admitir } = sistemaComAdmissao();
  const adm = admitir().dados.admissao;
  const aba = google.planilha.getSheetByName('ADMISSOES');
  const linha = aba.linhas.find((l) => l[0] === adm.id);
  linha[ctx.TABELAS.ADMISSOES.indexOf('data_admissao')] = 46315.5; // 20/10/2026 ao meio-dia
  ctx.novaExecucao();
  assert.equal(ctx.buscarPorId('ADMISSOES', adm.id).data_admissao, '2026-10-20');
});

test('medição de desempenho roda as ações sem erro e não mexe no banco real', () => {
  const { ctx, google } = carregarSistema();
  ctx.configurar();
  ctx.novaExecucao();
  const abasAntes = google.planilha.getSheets().map((a) => a.linhas.length).join(',');
  const saida = ctx.medirDesempenho();
  assert.doesNotMatch(saida, /erro|interrompida|ATENÇÃO/, saida);
  assert.match(saida, /Registrar atendimento/);
  assert.equal(google.planilha.getSheets().map((a) => a.linhas.length).join(','), abasAntes);
  assert.equal(google.criadas.length, 1);
});

/** Conta as chamadas ao Google feitas pela função, como numa execução nova. */
function contarChamadas(ctx, fn) {
  const nomes = ['batchGet', 'append', 'batchUpdate'];
  const originais = {};
  const cont = { batchGet: 0, append: 0, batchUpdate: 0, trava: 0 };
  nomes.forEach((n) => {
    originais[n] = vm.runInContext('Sheets.Spreadsheets.Values.' + n, ctx);
    ctx['__' + n] = (...a) => { cont[n]++; return originais[n](...a); };
    vm.runInContext('Sheets.Spreadsheets.Values.' + n + ' = __' + n, ctx);
  });
  const lock = vm.runInContext('LockService.getScriptLock', ctx);
  ctx.__lock = () => { cont.trava++; return lock(); };
  vm.runInContext('LockService.getScriptLock = __lock', ctx);
  ctx.novaExecucao();
  const r = fn();
  nomes.forEach((n) => { ctx['__orig'] = originais[n]; vm.runInContext('Sheets.Spreadsheets.Values.' + n + ' = __orig', ctx); });
  ctx.__orig = lock;
  vm.runInContext('LockService.getScriptLock = __orig', ctx);
  return { r, cont };
}

test('gravação pela API: registrar atendimento lê uma vez, grava uma linha nova e atualiza o resto de uma vez', () => {
  const { ctx, admitir } = sistemaComAdmissao();
  const adm = admitir().dados.admissao;
  const { r, cont } = contarChamadas(ctx, () =>
    ctx.apiRegistrarAtendimento({ observacao: 'Observação de teste', tipo_atendimento: 'BUSCA ATIVA', admissao_id: adm.id, data: '2026-10-14', hora: '10:00', publico: 'PACIENTE', descricao_demanda: 'HUMOR DEPRIMIDO OU ANSIOSO' }));
  assert.equal(r.ok, true, r.erro);
  // Três abas com linhas novas: o atendimento, a descrição da demanda do 1º atendimento e o registro de alterações.
  assert.deepEqual({ ...cont }, { batchGet: 1, append: 3, batchUpdate: 1, trava: 1 });
  assert.equal(r.dados.admissao.primeiro_atendimento, '2026-10-14');
});

test('gravação pela API: o que fica na memória depois de gravar e excluir é igual ao que está na planilha', () => {
  const { ctx, admitir, atender } = sistemaComAdmissao();
  const adm = admitir().dados.admissao;
  atender(adm, { data: '2026-10-13' });
  const tudo = () => JSON.stringify(Object.keys(ctx.TABELAS).map((t) => ctx.listar(t)));
  const verificar = (fn) => {
    ctx.novaExecucao();
    const r = fn();
    assert.equal(r.ok, true, r.erro);
    const naMemoria = tudo();
    ctx.novaExecucao();
    assert.equal(naMemoria, tudo());
    return r.dados;
  };
  const det = verificar(() => ctx.apiRegistrarAtendimento({ observacao: 'Observação de teste', tipo_atendimento: 'BUSCA ATIVA', admissao_id: adm.id, data: '2026-10-15', hora: '09:00', publico: 'PACIENTE' }));
  verificar(() => ctx.apiRegistrarAtividade({ admissao_id: adm.id, data: '2026-10-15', tipo: 'DISCUSSÃO DE CASO', quantidade: 1 }));
  const primeiro = det.atendimentos.find((a) => a.data === '2026-10-13');
  const depois = verificar(() => ctx.apiExcluirAtendimento(primeiro.id));
  assert.equal(depois.atendimentos.length, 1);
  assert.equal(depois.admissao.primeiro_atendimento, '2026-10-15');
  verificar(() => ctx.apiSalvarAdmissao({ ...depois.admissao, observacoes: 'depois da exclusão' }));
  ctx.novaExecucao();
  assert.equal(ctx.buscarPorId('ADMISSOES', adm.id).observacoes, 'depois da exclusão');
});

test('gravação pela API: se a operação falhar, as linhas alteradas nela não são gravadas', () => {
  const { ctx, paciente } = sistemaComAdmissao();
  ctx.novaExecucao();
  assert.throws(() => ctx.comTrava(() => {
    ctx.atualizar('PACIENTES', paciente.id, { nome: 'NOME ERRADO' });
    throw new Error('falhou no meio');
  }), /falhou no meio/);
  ctx.novaExecucao();
  assert.equal(ctx.buscarPorId('PACIENTES', paciente.id).nome, paciente.nome);
});

test('gravação pela API: a operação lê de novo depois de pegar a trava e não desfaz o que outra pessoa gravou', () => {
  const { ctx, google, paciente } = sistemaComAdmissao();
  ctx.novaExecucao();
  const outro = ctx.apiSalvarPaciente({ prontuario: '777', nome: 'Outro Paciente' }).dados;
  ctx.novaExecucao();
  ctx.listar('PACIENTES'); // leitura feita antes, nesta execução
  // Outra pessoa muda o outro paciente direto na planilha.
  const aba = google.planilha.getSheetByName('PACIENTES');
  aba.linhas.find((l) => l[0] === outro.id)[ctx.TABELAS.PACIENTES.indexOf('nome')] = 'NOME MUDADO POR OUTRA PESSOA';
  const r = ctx.apiSalvarPaciente({ id: paciente.id, prontuario: paciente.prontuario, nome: 'Francisca Kelyane Souza' });
  assert.equal(r.ok, true, r.erro);
  ctx.novaExecucao();
  assert.equal(ctx.buscarPorId('PACIENTES', outro.id).nome, 'NOME MUDADO POR OUTRA PESSOA');
  assert.equal(ctx.buscarPorId('PACIENTES', paciente.id).nome, 'FRANCISCA KELYANE SOUZA');
});

test('abertura: os dados da primeira tela vão junto com a página, como JSON seguro dentro de <script>', () => {
  const { ctx, admitir } = sistemaComAdmissao();
  admitir({ observacoes: 'texto com </script><b>' });
  ctx.novaExecucao();
  const json = ctx.dadosIniciaisDaPagina();
  assert.doesNotMatch(json, /</);
  const r = JSON.parse(json);
  assert.equal(r.ok, true, r.erro);
  assert.equal(r.dados.usuario.perfil, 'COORDENAÇÃO');
  assert.ok(r.dados.unidades.length > 0);
  assert.equal(r.dados.painel.itens.length, 1);
  assert.equal(r.dados.painel.itens[0].observacoes, 'texto com </script><b>');
  const pagina = fs.readFileSync(path.join(__dirname, '..', 'src', 'ui', 'Index.html'), 'utf8');
  assert.match(pagina, /var DADOS_INICIAIS = <\?!= typeof dadosIniciais === 'undefined' \? 'null' : dadosIniciais \?>;/);
});

test('abertura: sem acesso, a página leva o erro para a tela mostrar', () => {
  const { ctx, google } = carregarSistema();
  ctx.configurar();
  ctx.novaExecucao();
  google.sessao.email = 'sem.cadastro@exemplo.com';
  const r = JSON.parse(ctx.dadosIniciaisDaPagina());
  assert.equal(r.ok, false);
  assert.match(r.erro, /não tem acesso/);
});

test('v27: configurar converte uma vez as prioridades de solicitação de horas para dias úteis', () => {
  const sis = sistemaComAdmissao();
  const { ctx, admitir } = sis;
  const adm = admitir().dados.admissao;
  const i = solicitar(sis, adm).dados.interconsultas[0];
  // Planilha anterior à v27: prazos em horas, sem o parâmetro, e uma interconsulta gravada com prazo_horas.
  ctx.comTrava(() => {
    ctx.listar('PRIORIDADES').filter(p => p.tipo === 'SOLICITAÇÃO').forEach((p, n) => {
      ctx.atualizar('PRIORIDADES', p.id, { prazo: String([24, 48, 72][n]), periodicidade: 'Atender em até ' + [24, 48, 72][n] + 'h' });
    });
    ctx.excluir('PARAMETROS', ctx.listar('PARAMETROS').find(p => p.chave === 'PRAZO_SOLICITACAO_EM_DIAS').id);
    ctx.atualizar('INTERCONSULTAS', i.id, { prazo_horas: '48', prazo_dias_uteis: '' });
  });
  ctx.novaExecucao();
  const antiga = ctx.apiObterAdmissao(adm.id).dados.interconsultas[0];
  assert.equal(antiga.prazo_resposta, '2026-10-21'); // 48h viram 2 dias úteis após 19/10

  ctx.novaExecucao();
  ctx.configurar();
  ctx.novaExecucao();
  const solicitacao = () => ctx.listar('PRIORIDADES').filter(p => p.tipo === 'SOLICITAÇÃO');
  assert.equal(solicitacao().map(p => p.prazo).join(','), '1,2,3');
  assert.equal(solicitacao()[1].periodicidade, 'Atender em até 2 dias úteis');
  assert.equal(ctx.parametro('PRAZO_SOLICITACAO_EM_DIAS', ''), 'SIM');

  // A conversão não se repete: um prazo de 30 dias úteis definido depois continua 30.
  ctx.comTrava(() => ctx.atualizar('PRIORIDADES', solicitacao()[2].id, { prazo: '30' }));
  ctx.novaExecucao();
  ctx.configurar();
  ctx.novaExecucao();
  assert.equal(solicitacao()[2].prazo, '30');
  assert.equal(ctx.listar('PARAMETROS').filter(p => p.chave === 'PRAZO_SOLICITACAO_EM_DIAS').length, 1);
});

test('v27: descrição da demanda é exigida no 1º atendimento e corrigível depois, só ela', () => {
  const { ctx, admitir, j } = sistemaComAdmissao();
  const adm = admitir().dados.admissao;
  ctx.novaExecucao();
  const base = { admissao_id: adm.id, data: '2026-10-14', hora: '10:00', publico: 'PACIENTE', tipo_atendimento: 'BUSCA ATIVA', justificativa_id: j.id };
  const sem = ctx.apiRegistrarAtendimento(base);
  assert.equal(sem.ok, false);
  assert.match(sem.erro, /descrição da demanda/);
  ctx.novaExecucao();
  const primeiro = ctx.apiRegistrarAtendimento({ observacao: 'Observação de teste', ...base, descricao_demanda: 'HUMOR DEPRIMIDO OU ANSIOSO' });
  assert.equal(primeiro.ok, true, primeiro.erro);
  assert.equal(primeiro.dados.admissao.descricao_demanda, 'HUMOR DEPRIMIDO OU ANSIOSO');
  // Os retornos não pedem a descrição de novo.
  ctx.novaExecucao();
  assert.equal(ctx.apiRegistrarAtendimento({ observacao: 'Observação de teste', ...base, data: '2026-10-16' }).ok, true);

  ctx.novaExecucao();
  assert.equal(ctx.apiSalvarDescricaoDemanda({ id: adm.id, descricao_demanda: '' }).ok, false);
  ctx.novaExecucao();
  const antes = ctx.buscarPorId('ADMISSOES', adm.id);
  ctx.novaExecucao();
  const corr = ctx.apiSalvarDescricaoDemanda({ id: adm.id, descricao_demanda: 'RISCO DE SUICÍDIO', unidade_id: 'outra', justificativa_id: 'x', observacoes: 'não muda' });
  assert.equal(corr.ok, true, corr.erro);
  assert.equal(corr.dados.admissao.descricao_demanda, 'RISCO DE SUICÍDIO');
  ctx.novaExecucao();
  const depois = ctx.buscarPorId('ADMISSOES', adm.id);
  for (const campo of ['unidade_id', 'justificativa_id', 'observacoes', 'primeiro_atendimento', 'status']) {
    assert.equal(depois[campo], antes[campo], campo);
  }
});

test('v27: compilado não tem mais a seção "Necessidade de acompanhamento"', () => {
  const { ctx, admitir, atender } = sistemaComAdmissao();
  atender(admitir().dados.admissao);
  const c = ctx.apiCompilado({ ano: '2026', mes: '10', eixo: 'UNIDADE' });
  assert.equal(c.ok, true, c.erro);
  assert.equal(c.dados.secoes.some(s => /Necessidade de acompanhamento/i.test(s.titulo)), false);
  assert.equal(c.dados.secoes.some(s => s.linhas.some(l => /IMPOSSIBILITADO/i.test(l.rotulo))), false);
});

test('cota do Google: linhas novas vão numa gravação por aba e a recusa por cota espera e tenta de novo', () => {
  const { ctx, google } = carregarSistema();
  const V = google.globais.Sheets.Spreadsheets.Values;
  const chamadas = { append: 0, batchUpdate: 0 };
  const originais = { append: V.append, batchUpdate: V.batchUpdate };
  V.append = (...a) => { chamadas.append++; return originais.append(...a); };
  V.batchUpdate = (...a) => { chamadas.batchUpdate++; return originais.batchUpdate(...a); };
  ctx.configurar();
  // Aqui se mede só o agrupamento das linhas: o registro de alterações (uma aba a mais) fica desligado.
  vm.runInContext('_semAuditoria = true', ctx);
  // Banco novo: centenas de linhas, no máximo uma gravação por aba (o limite do Google é 60 por minuto).
  assert.ok(chamadas.append <= Object.keys(ctx.TABELAS).length, 'appends: ' + chamadas.append);
  ctx.novaExecucao();
  assert.equal(ctx.listar('UNIDADES').length, 18);

  // Inserido e alterado na mesma operação: a linha nova já sai com o valor alterado, numa gravação só.
  chamadas.append = 0;
  ctx.novaExecucao();
  const r = ctx.comTrava(() => {
    const s = ctx.inserir('SETORES', { nome: 'SETOR NOVO', ordem: 99, ativo: 'SIM' });
    ctx.atualizar('SETORES', s.id, { ativo: 'NÃO' });
    assert.equal(ctx.buscarPorId('SETORES', s.id).ativo, 'NÃO');
    return s;
  });
  assert.equal(chamadas.append, 1);
  ctx.novaExecucao();
  assert.equal(ctx.buscarPorId('SETORES', r.id).ativo, 'NÃO');
  // A linha da aba é conhecida depois da gravação: alterar de novo não duplica o registro.
  ctx.comTrava(() => {
    const s = ctx.inserir('SETORES', { nome: 'OUTRO SETOR', ordem: 100, ativo: 'SIM' });
    ctx.listar('PACIENTES'); // uma leitura no meio envia as linhas novas antes
    ctx.atualizar('SETORES', s.id, { nome: 'OUTRO SETOR RENOMEADO' });
    ctx.excluir('SETORES', r.id);
  });
  ctx.novaExecucao();
  const setores = ctx.listar('SETORES').map(s => s.nome);
  assert.equal(setores.filter(n => n === 'OUTRO SETOR RENOMEADO').length, 1);
  assert.equal(setores.includes('OUTRO SETOR'), false);
  assert.equal(setores.includes('SETOR NOVO'), false);

  // Recusa por cota: espera e tenta de novo, sem perder a gravação.
  let recusas = 1;
  const esperas = [];
  ctx.Utilities.sleep = (ms) => esperas.push(ms);
  V.append = (...a) => {
    if (recusas-- > 0) throw new Error("Quota exceeded for quota metric 'Write requests' and limit 'Write requests per minute per user'");
    return originais.append(...a);
  };
  ctx.novaExecucao();
  const p = ctx.apiSalvarPaciente({ prontuario: '777', nome: 'Paciente da Cota' });
  assert.equal(p.ok, true, p.erro);
  assert.equal(esperas.length, 1);
  ctx.novaExecucao();
  assert.ok(ctx.listar('PACIENTES').some(x => x.prontuario === '777'));
  // Outros erros não são repetidos.
  V.append = () => { throw new Error('Permissão negada'); };
  ctx.novaExecucao();
  assert.equal(ctx.apiSalvarPaciente({ prontuario: '778', nome: 'Outro' }).ok, false);
  assert.equal(esperas.length, 1);
});

test('histórico completo do paciente: todas as internações, do mais recente para o mais antigo', () => {
  const sis = sistemaComAdmissao();
  const { ctx, paciente, unidade, j, admitir, atender, desfecho } = sis;
  const alta = ctx.listar('JUSTIFICATIVAS').find(x => x.nome === 'RISCO DE SUICÍDIO');
  const uti = ctx.listar('UNIDADES').find(u => u.nome === 'UTI 1');
  const primeira = admitir().dados.admissao;
  const pedido = solicitar(sis, primeira, { data_solicitacao: '2026-10-13', hora_solicitacao: '08:00', para_quem: 'FAMILIAR', familiar_parentesco: 'mãe' });
  assert.equal(pedido.ok, true, pedido.erro);
  const i = pedido.dados.interconsultas[0];
  assert.equal(atender(primeira, { data: '2026-10-13', hora: '09:00', justificativa_id: j.id, interconsulta_id: i.id, publico: 'FAMÍLIA', quantidade: '2' }).ok, true);
  assert.equal(atender(primeira, { data: '2026-10-14', hora: '10:00', justificativa_id: j.id }).ok, true);
  assert.equal(atender(primeira, { data: '2026-10-15', hora: '10:00', justificativa_id: alta.id }).ok, true);
  ctx.novaExecucao();
  const tr = ctx.apiTransferirPaciente({ admissao_id: primeira.id, setor_id: uti.setor_id, unidade_id: uti.id, data: '2026-10-15', hora: '14:00',
    demanda_mudou: 'SIM', descricao_demanda: 'RISCO DE SUICÍDIO' });
  assert.equal(tr.ok, true, tr.erro);
  ctx.novaExecucao();
  assert.equal(ctx.apiSalvarDesfechoAdmissao({ id: primeira.id, desfecho_id: desfecho('ALTA PSICOLÓGICA').id, data_desfecho: '2026-10-15' }).ok, true);
  ctx.novaExecucao();
  assert.equal(ctx.apiRetomarAcompanhamento({ id: primeira.id, data: '2026-10-16', justificativa_id: alta.id }).ok, true);
  ctx.novaExecucao();
  assert.equal(ctx.apiSalvarDesfechoAdmissao({ id: primeira.id, desfecho_id: desfecho('ALTA').id, data_desfecho: '2026-10-17' }).ok, true);
  ctx.novaExecucao();
  const segunda = ctx.apiSalvarEntradaAdmissao({ paciente_id: paciente.id, data_admissao: '2026-10-19', unidade_id: unidade.id }).dados.admissao;
  assert.equal(atender(segunda, { data: '2026-10-20', hora: '08:30', justificativa_id: j.id }).ok, true);

  ctx.novaExecucao();
  const r = ctx.apiHistoricoPaciente(paciente.id);
  assert.equal(r.ok, true, r.erro);
  const h = r.dados;
  assert.equal(h.paciente.id, paciente.id);
  assert.deepEqual({ ...h.resumo }, { internacoes: 2, atendimentos: 4, solicitacoes: 1, desfechos: 2 });
  assert.equal(h.internacoes[0].admissao.id, segunda.id); // a mais recente primeiro
  assert.equal(h.internacoes[1].admissao.id, primeira.id);

  const tipos = h.internacoes[1].eventos.map(e => e.tipo + ' ' + e.data);
  assert.deepEqual([...tipos], [
    'DESFECHO 2026-10-17',
    'RETOMADA 2026-10-16',
    'DESFECHO 2026-10-15',
    'DEMANDA 2026-10-15',
    'TRANSFERÊNCIA 2026-10-15',
    'JUSTIFICATIVA 2026-10-15',
    'ATENDIMENTO 2026-10-15',
    'ATENDIMENTO 2026-10-14',
    'JUSTIFICATIVA 2026-10-13',
    'DEMANDA 2026-10-13',
    'ATENDIMENTO 2026-10-13',
    'SOLICITAÇÃO 2026-10-13',
    'ENTRADA 2026-10-09'
  ]);
  const ev = (tipo, data) => h.internacoes[1].eventos.find(e => e.tipo === tipo && e.data === data);
  assert.equal(ev('JUSTIFICATIVA', '2026-10-13').de, '');
  assert.equal(ev('JUSTIFICATIVA', '2026-10-13').para, j.nome);
  assert.equal(ev('JUSTIFICATIVA', '2026-10-15').de, j.nome);
  assert.equal(ev('JUSTIFICATIVA', '2026-10-15').para, 'RISCO DE SUICÍDIO');
  const fam = ev('ATENDIMENTO', '2026-10-13');
  assert.equal(fam.publico, 'FAMÍLIA');
  assert.equal(Number(fam.quantidade), 2);
  assert.equal(fam.hora, '09:00');
  assert.ok(fam.profissional_nome);
  assert.equal(fam.tipo_prazo, 'PRIMEIRO');
  assert.equal(fam.interconsultas_respondidas[0], i.id);
  const sol = ev('SOLICITAÇÃO', '2026-10-13');
  assert.equal(sol.hora, '08:00');
  assert.equal(sol.prioridade, 'ALTA');
  assert.equal(sol.para_quem, 'FAMILIAR');
  assert.equal(sol.resultado, 'SIM');
  assert.equal(sol.respondida_em, '2026-10-13 09:00');
  const transf = ev('TRANSFERÊNCIA', '2026-10-15');
  assert.equal(transf.origem_nome, 'CM 2');
  assert.equal(transf.destino_nome, 'UTI 1');
  assert.equal(ev('DESFECHO', '2026-10-15').vigente, 'NÃO'); // seguido de retomada
  assert.equal(ev('DESFECHO', '2026-10-17').encerra_admissao, 'SIM');
  assert.equal(ev('RETOMADA', '2026-10-16').desfecho_anterior, 'ALTA PSICOLÓGICA');
  assert.equal(ev('DEMANDA', '2026-10-13').origem, 'AVALIAÇÃO');
  assert.equal(ev('DEMANDA', '2026-10-13').descricao, 'HUMOR DEPRIMIDO OU ANSIOSO');
  assert.equal(ev('DEMANDA', '2026-10-15').origem, 'TRANSFERÊNCIA');
  assert.equal(ev('DEMANDA', '2026-10-15').de, 'HUMOR DEPRIMIDO OU ANSIOSO');
  assert.equal(ev('DEMANDA', '2026-10-15').descricao, 'RISCO DE SUICÍDIO');
  assert.equal(ev('DEMANDA', '2026-10-15').unidade_nome, 'UTI 1');
  assert.equal(h.internacoes[1].admissao.descricao_demanda, 'RISCO DE SUICÍDIO');

  ctx.novaExecucao();
  assert.equal(ctx.apiHistoricoPaciente('nao-existe').ok, false);
  // Só consulta: nada muda na planilha.
  ctx.novaExecucao();
  const antes = JSON.stringify(ctx.listar('ADMISSOES'));
  ctx.novaExecucao();
  ctx.apiHistoricoPaciente(paciente.id);
  ctx.novaExecucao();
  assert.equal(JSON.stringify(ctx.listar('ADMISSOES')), antes);
});

test('descrição da demanda (opção 2): editar substitui, mudança registra com data e unidade, e o compilado conta cada registro', () => {
  const { ctx, admitir, atender, unidade } = sistemaComAdmissao();
  const uti = ctx.listar('UNIDADES').find(u => u.nome === 'UTI 1');
  const cm1 = ctx.listar('UNIDADES').find(u => u.nome === 'CM 1');
  const adm = admitir().dados.admissao;
  const contagem = (mes, nomeUnidade) => {
    ctx.novaExecucao();
    const c = ctx.apiCompilado({ ano: '2026', mes: String(mes), eixo: 'UNIDADE', grupo: 'TODOS' }).dados;
    const col = c.colunas.findIndex(x => x.nome === nomeUnidade);
    const sec = c.secoes.find(s => s.titulo === 'Descrição da demanda');
    const r = {};
    sec.linhas.forEach(l => { if (l.valores[col]) r[l.rotulo] = l.valores[col]; });
    return r;
  };
  const registros = () => { ctx.novaExecucao(); return ctx.listar('DESCRICOES_DEMANDA').filter(d => d.admissao_id === adm.id && !d.excluido_em); };

  // 1º atendimento: registro inicial na data e na unidade do atendimento.
  assert.equal(atender(adm, { data: '2026-10-13', descricao_demanda: 'HUMOR DEPRIMIDO OU ANSIOSO' }).ok, true);
  assert.equal(registros().length, 1);
  assert.equal(registros()[0].origem, 'AVALIAÇÃO');
  assert.equal(registros()[0].unidade_id, unidade.id);
  assert.deepEqual(contagem(10, 'CM 2'), { 'HUMOR DEPRIMIDO OU ANSIOSO': 1, 'TOTAL': 1 });
  // Um retorno não registra a descrição de novo.
  assert.equal(atender(adm, { data: '2026-10-14', descricao_demanda: 'RISCO DE SUICÍDIO' }).ok, true);
  assert.equal(registros().length, 1);

  // Editar (erro de preenchimento): substitui, sem registro novo.
  ctx.novaExecucao();
  const ed = ctx.apiSalvarDescricaoDemanda({ id: adm.id, descricao_demanda: 'RISCO DE SUICÍDIO' });
  assert.equal(ed.ok, true, ed.erro);
  assert.equal(ed.dados.admissao.descricao_demanda, 'RISCO DE SUICÍDIO');
  assert.equal(registros().length, 1);
  assert.deepEqual(contagem(10, 'CM 2'), { 'RISCO DE SUICÍDIO': 1, 'TOTAL': 1 });
  ctx.novaExecucao();
  assert.equal(ctx.apiSalvarDescricaoDemanda({ id: adm.id, descricao_demanda: 'INVENTADA' }).ok, false);

  // A demanda mudou: novo registro, sem apagar o anterior.
  ctx.novaExecucao();
  const mesma = ctx.apiMudarDescricaoDemanda({ id: adm.id, descricao_demanda: 'RISCO DE SUICÍDIO', data: '2026-10-16', hora: '09:00' });
  assert.equal(mesma.ok, false);
  assert.match(mesma.erro, /já é a descrição atual/);
  ctx.novaExecucao();
  assert.equal(ctx.apiMudarDescricaoDemanda({ id: adm.id, descricao_demanda: 'INTERNAÇÃO PROLONGADA', data: '2026-10-12', hora: '09:00' }).ok, false);
  ctx.novaExecucao();
  assert.equal(ctx.apiMudarDescricaoDemanda({ id: adm.id, descricao_demanda: 'INTERNAÇÃO PROLONGADA', data: '2026-10-21', hora: '09:00' }).ok, false);
  ctx.novaExecucao();
  const mud = ctx.apiMudarDescricaoDemanda({ id: adm.id, descricao_demanda: 'INTERNAÇÃO PROLONGADA', data: '2026-10-16', hora: '09:00' });
  assert.equal(mud.ok, true, mud.erro);
  assert.equal(mud.dados.admissao.descricao_demanda, 'INTERNAÇÃO PROLONGADA');
  assert.equal(mud.dados.descricoes.length, 2);
  assert.deepEqual([...mud.dados.descricoes.map(d => d.origem)], ['AVALIAÇÃO', 'MUDANÇA']);
  assert.deepEqual(contagem(10, 'CM 2'), { 'RISCO DE SUICÍDIO': 1, 'INTERNAÇÃO PROLONGADA': 1, 'TOTAL': 2 });

  // Transferência em que a demanda continua a mesma: não conta de novo.
  ctx.novaExecucao();
  const t1 = ctx.apiTransferirPaciente({ admissao_id: adm.id, setor_id: uti.setor_id, unidade_id: uti.id, data: '2026-10-17', hora: '08:00', demanda_mudou: 'NÃO' });
  assert.equal(t1.ok, true, t1.erro);
  assert.equal(registros().length, 2);
  assert.deepEqual(contagem(10, 'UTI 1'), {});
  // Transferência em que a demanda mudou: registra ali, na unidade de destino.
  ctx.novaExecucao();
  assert.equal(ctx.apiTransferirPaciente({ admissao_id: adm.id, setor_id: cm1.setor_id, unidade_id: cm1.id, data: '2026-10-19', hora: '08:00',
    demanda_mudou: 'SIM', descricao_demanda: '' }).ok, false, 'Mudou sem dizer a nova demanda');
  ctx.novaExecucao();
  assert.equal(ctx.listar('TRANSFERENCIAS').length, 1, 'A transferência recusada não fica gravada');
  ctx.novaExecucao();
  const t2 = ctx.apiTransferirPaciente({ admissao_id: adm.id, setor_id: cm1.setor_id, unidade_id: cm1.id, data: '2026-10-19', hora: '08:00',
    demanda_mudou: 'SIM', descricao_demanda: 'HUMOR DEPRIMIDO OU ANSIOSO' });
  assert.equal(t2.ok, true, t2.erro);
  const ultima = t2.dados.descricoes.at(-1);
  assert.equal(ultima.origem, 'TRANSFERÊNCIA');
  assert.equal(ultima.unidade_id, cm1.id);
  assert.equal(ultima.transferencia_id, t2.dados.transferencias.at(-1).id);
  assert.deepEqual(contagem(10, 'CM 1'), { 'HUMOR DEPRIMIDO OU ANSIOSO': 1, 'TOTAL': 1 });

  // Mudança registrada por engano: excluir volta a descrição anterior. A do 1º atendimento não se exclui assim.
  ctx.novaExecucao();
  const ex = ctx.apiExcluirDescricaoDemanda(ultima.id);
  assert.equal(ex.ok, true, ex.erro);
  assert.equal(ex.dados.admissao.descricao_demanda, 'INTERNAÇÃO PROLONGADA');
  assert.deepEqual(contagem(10, 'CM 1'), {});
  ctx.novaExecucao();
  assert.equal(ctx.apiExcluirDescricaoDemanda(registros()[0].id).ok, false);

  // Cada registro conta no mês dele.
  vm.runInContext("hoje = function () { return '2026-11-03'; }; agora = function () { return '2026-11-03 12:00'; }", ctx);
  ctx.novaExecucao();
  assert.equal(ctx.apiMudarDescricaoDemanda({ id: adm.id, descricao_demanda: 'RISCO DE SUICÍDIO', data: '2026-11-03', hora: '10:00' }).ok, true);
  assert.deepEqual(contagem(11, 'CM 1'), { 'RISCO DE SUICÍDIO': 1, 'TOTAL': 1 });
  assert.equal(contagem(10, 'CM 2')['TOTAL'], 2);
});

test('descrição da demanda: internação antiga conta pela admissão, a mudança preserva a antiga e a exclusão do 1º atendimento move o registro', () => {
  const { ctx, admitir, atender, unidade } = sistemaComAdmissao();
  const adm = admitir().dados.admissao;
  assert.equal(atender(adm, { data: '2026-10-13', descricao_demanda: 'HUMOR DEPRIMIDO OU ANSIOSO' }).ok, true);
  assert.equal(atender(adm, { data: '2026-10-15' }).ok, true);
  // Como era antes desta versão: a descrição só na admissão, sem registros.
  ctx.comTrava(() => ctx.listar('DESCRICOES_DEMANDA').forEach(d => ctx.excluir('DESCRICOES_DEMANDA', d.id)));
  ctx.novaExecucao();
  let det = ctx.apiObterAdmissao(adm.id).dados;
  assert.equal(det.descricoes.length, 1);
  assert.equal(det.descricoes[0].origem, 'LEGADO');
  assert.equal(det.descricoes[0].data, '2026-10-13'); // data do 1º atendimento
  ctx.novaExecucao();
  const c = ctx.apiCompilado({ ano: '2026', mes: '10', eixo: 'UNIDADE' }).dados;
  const col = c.colunas.findIndex(x => x.nome === 'CM 2');
  assert.equal(c.secoes.find(s => s.titulo === 'Descrição da demanda').linhas.find(l => l.rotulo === 'HUMOR DEPRIMIDO OU ANSIOSO').valores[col], 1);
  ctx.novaExecucao();
  const mud = ctx.apiMudarDescricaoDemanda({ id: adm.id, descricao_demanda: 'RISCO DE SUICÍDIO', data: '2026-10-16', hora: '10:00' });
  assert.equal(mud.ok, true, mud.erro);
  assert.deepEqual([...mud.dados.descricoes.map(d => d.origem + ' ' + d.descricao)],
    ['LEGADO HUMOR DEPRIMIDO OU ANSIOSO', 'MUDANÇA RISCO DE SUICÍDIO']);
  assert.equal(mud.dados.descricoes[0].unidade_id, unidade.id);

  // Exclusão do 1º atendimento: a descrição inicial passa para o novo 1º atendimento.
  const outra = sistemaComAdmissao();
  const adm2 = outra.admitir().dados.admissao;
  const p1 = outra.atender(adm2, { data: '2026-10-13', descricao_demanda: 'HUMOR DEPRIMIDO OU ANSIOSO' }).dados.atendimentos[0];
  outra.atender(adm2, { data: '2026-10-15', hora: '11:00' });
  outra.ctx.novaExecucao();
  det = outra.ctx.apiExcluirAtendimento(p1.id).dados;
  assert.equal(det.descricoes.length, 1);
  assert.equal(det.descricoes[0].data, '2026-10-15');
  assert.equal(det.descricoes[0].hora, '11:00');
  assert.equal(det.descricoes[0].descricao, 'HUMOR DEPRIMIDO OU ANSIOSO');
  // Sem nenhum atendimento, deixa de contar; o próximo 1º atendimento registra de novo.
  outra.ctx.novaExecucao();
  det = outra.ctx.apiExcluirAtendimento(det.atendimentos[0].id).dados;
  assert.equal(det.descricoes.length, 0);
  assert.equal(det.admissao.status, 'AGUARDANDO 1º ATENDIMENTO');
  const denovo = outra.atender(adm2, { data: '2026-10-16' });
  assert.equal(denovo.ok, true, denovo.erro);
  assert.equal(denovo.dados.descricoes.length, 1);
  assert.equal(denovo.dados.descricoes[0].data, '2026-10-16');
});

test('compilado: atendimentos por tipo da solicitação, com equipe ao lado de interconsulta', () => {
  const sis = sistemaComAdmissao();
  const { ctx, admitir, atender } = sis;
  const adm = admitir().dados.admissao;
  const i = solicitar(sis, adm).dados.interconsultas[0];
  assert.equal(atender(adm, { data: '2026-10-13', tipo_atendimento: 'EQUIPE' }).ok, true);
  assert.equal(atender(adm, { data: '2026-10-14', tipo_atendimento: 'EQUIPE', publico: 'PACIENTE E FAMÍLIA', quantidade: '2' }).ok, true);
  assert.equal(atender(adm, { data: '2026-10-19', tipo_atendimento: 'INTERCONSULTA', interconsulta_id: i.id }).ok, true);
  assert.equal(atender(adm, { data: '2026-10-20', hora: '09:00', tipo_atendimento: 'BUSCA ATIVA' }).ok, true);
  ctx.novaExecucao();
  const c = ctx.apiCompilado({ ano: '2026', mes: '10', eixo: 'UNIDADE' }).dados;
  const sec = c.secoes.find(s => s.titulo === 'Atendimentos por tipo da solicitação');
  assert.ok(sec);
  const total = rot => sec.linhas.find(l => l.rotulo === rot).total;
  assert.deepEqual(sec.linhas.map(l => l.rotulo).join(','), 'INTERCONSULTA,EQUIPE,BUSCA ATIVA,ESPONTÂNEA,SEGUIMENTO PSICOLÓGICO,TOTAL');
  assert.equal(total('EQUIPE'), 2);
  assert.equal(total('INTERCONSULTA'), 1);
  assert.equal(total('BUSCA ATIVA'), 1);
  assert.equal(total('TOTAL'), 4);
  // A tela de registro oferece as duas opções.
  ctx.novaExecucao();
  assert.ok(ctx.apiInicio().dados.tipos_atendimento.includes('EQUIPE'));
  assert.ok(ctx.apiInicio().dados.tipos_atendimento.includes('INTERCONSULTA'));
});

test('limparDadosDeTeste: apaga pacientes e registros, mantém as configurações e faz uma cópia antes', () => {
  const sis = sistemaComAdmissao();
  const { ctx, google, admitir, atender } = sis;
  const adm = admitir().dados.admissao;
  solicitar(sis, adm);
  atender(adm, { data: '2026-10-13' });
  ctx.novaExecucao();
  ctx.apiRegistrarAtividade({ admissao_id: adm.id, data: '2026-10-13', tipo: 'DISCUSSÃO DE CASO', quantidade: 1 });
  ctx.novaExecucao();
  ctx.apiRegistrarReuniao({ data: '2026-10-13', unidade_id: ctx.listar('UNIDADES')[0].id, tipo: 'GRUPO', quantidade: 1 });
  ctx.novaExecucao();
  const configuracao = ['SETORES', 'UNIDADES', 'PROFISSIONAIS', 'LISTAS', 'PRIORIDADES', 'MOTIVOS_SOLICITACAO', 'JUSTIFICATIVAS',
    'FERIADOS', 'DESFECHOS', 'PARAMETROS'];
  // Toda aba é configuração (fica), registro (sai) ou o registro de alterações (fica): uma aba nova precisa entrar numa lista.
  assert.deepEqual([...configuracao, ...ctx.TABELAS_DE_REGISTROS, 'AUDITORIA'].sort(), Object.keys(ctx.TABELAS).sort());
  const antes = JSON.stringify(configuracao.map(t => ctx.listar(t)));
  assert.ok(ctx.listar('PACIENTES').length > 0 && ctx.listar('ATENDIMENTOS').length > 0 && ctx.listar('REUNIOES').length > 0);

  // Só a coordenação.
  google.sessao.email = 'outra@exemplo.com';
  ctx.novaExecucao();
  assert.throws(() => ctx.limparDadosDeTeste(), /não tem acesso/);
  google.sessao.email = 'coordenacao@exemplo.com';

  ctx.novaExecucao();
  const resumo = ctx.limparDadosDeTeste();
  assert.match(resumo, /Cópia de segurança/);
  assert.match(resumo, /PACIENTES: 1/);
  // A cópia guarda os dados como estavam.
  const copia = google.planilha.copias[0];
  assert.ok(copia.getSheetByName('PACIENTES').linhas.length > 1);

  ctx.novaExecucao();
  for (const t of ctx.TABELAS_DE_REGISTROS) assert.equal(ctx.listar(t).length, 0, t);
  assert.equal(JSON.stringify(configuracao.map(t => ctx.listar(t))), antes);
  // O cabeçalho continua e o sistema volta a funcionar normalmente.
  assert.equal(google.planilha.getSheetByName('PACIENTES').linhas.length, 1);
  ctx.novaExecucao();
  const novo = ctx.apiSalvarPaciente({ prontuario: '123', nome: 'Primeiro Paciente Real' });
  assert.equal(novo.ok, true, novo.erro);
  ctx.novaExecucao();
  assert.equal(ctx.listar('PACIENTES').length, 1);
  assert.equal(ctx.apiGestao({}).dados.itens.length, 0);
});

test('abertura: sem todas as permissões do Google, a página pede para autorizar de novo em vez do erro técnico', () => {
  const { ctx } = carregarSistema();
  ctx.configurar();
  let status = 'REQUIRED';
  ctx.ScriptApp = {
    AuthMode: { FULL: 'FULL' }, AuthorizationStatus: { REQUIRED: 'REQUIRED', NOT_REQUIRED: 'NOT_REQUIRED' },
    getAuthorizationInfo: () => ({ getAuthorizationStatus: () => status, getAuthorizationUrl: () => 'https://script.google.com/autorizar?x=1&y="2"' })
  };
  let html = '';
  ctx.HtmlService = {
    createHtmlOutput: (conteudo) => { html = conteudo; const p = { setTitle: () => p, addMetaTag: () => p }; return p; },
    createTemplateFromFile: () => ({ evaluate: () => { html = 'SISTEMA'; const p = { setTitle: () => p, addMetaTag: () => p, setXFrameOptionsMode: () => p }; return p; } })
  };
  vm.runInContext('ScriptApp = this.ScriptApp; HtmlService = this.HtmlService; HtmlService.XFrameOptionsMode = { DEFAULT: 1 }', ctx);
  ctx.doGet();
  assert.match(html, /falta autorizar o acesso/);
  assert.match(html, /Selecionar tudo/);
  assert.match(html, /href="https:\/\/script\.google\.com\/autorizar\?x=1&amp;y=&quot;2&quot;" target="_top"/);
  status = 'NOT_REQUIRED';
  ctx.novaExecucao();
  ctx.doGet();
  assert.equal(html, 'SISTEMA');
});

test('permissão da planilha: sem acesso de edição, a mensagem diz o que pedir à coordenação', () => {
  const { ctx, google } = carregarSistema();
  ctx.configurar();
  ctx.novaExecucao();
  const append = google.globais.Sheets.Spreadsheets.Values.append;
  google.globais.Sheets.Spreadsheets.Values.append = () => {
    throw new Error('Falha na chamada de API para sheets.spreadsheets.values.append com o erro The caller does not have permission');
  };
  const r = ctx.apiSalvarPaciente({ prontuario: '555', nome: 'Paciente Sem Permissão' });
  assert.equal(r.ok, false);
  assert.match(r.erro, /não tem permissão para gravar na planilha/);
  assert.match(r.erro, /coordenacao@exemplo\.com/);
  assert.match(r.erro, /Editor/);
  google.globais.Sheets.Spreadsheets.Values.append = append;
  ctx.novaExecucao();
  assert.equal(ctx.apiSalvarPaciente({ prontuario: '555', nome: 'Paciente Com Permissão' }).ok, true);
  // Os outros erros continuam como vieram.
  ctx.novaExecucao();
  assert.match(ctx.apiSalvarPaciente({ prontuario: '555', nome: 'Repetido' }).erro, /prontuário|cadastrad/i);
});

test('excluir paciente: só a coordenação; internação vazia sai junto; com registros, recusa e diz o quê', () => {
  const sis = sistemaComAdmissao();
  const { ctx, admitir, paciente } = sis;
  ctx.novaExecucao();
  const engano = ctx.apiSalvarPaciente({ prontuario: '999', nome: 'Sebastião Matias de Lima' }).dados;
  // Profissional comum não exclui.
  ctx.novaExecucao();
  ctx.comTrava(() => ctx.inserir('PROFISSIONAIS', { nome: 'PSI', email: 'psi@exemplo.com', categoria: 'PROFISSIONAL DA EMPRESA', perfil: 'PROFISSIONAL', ativo: 'SIM' }));
  vm.runInContext("Session = { getActiveUser: function () { return { getEmail: function () { return 'psi@exemplo.com'; } }; } }", ctx);
  ctx.novaExecucao();
  assert.match(ctx.apiExcluirPaciente(engano.id).erro, /coordenação/);
  vm.runInContext("Session = { getActiveUser: function () { return { getEmail: function () { return 'coordenacao@exemplo.com'; } }; } }", ctx);
  // Internação com atendimento: não exclui e diz o que impede.
  const adm = admitir().dados.admissao;
  sis.atender(adm, { data: '2026-10-13' });
  ctx.novaExecucao();
  const comInternacao = ctx.apiExcluirPaciente(paciente.id);
  assert.equal(comInternacao.ok, false);
  assert.match(comInternacao.erro, /internação de 09\/10\/2026: 1 atendimento\(s\), 1 descrição\(ões\) da demanda/);
  ctx.novaExecucao();
  assert.ok(ctx.buscarPorId('ADMISSOES', adm.id), 'Nada é apagado quando recusa');
  // Excluído o atendimento, a internação fica vazia e sai junto com o paciente.
  ctx.novaExecucao();
  assert.equal(ctx.apiExcluirAtendimento(ctx.listar('ATENDIMENTOS')[0].id).ok, true);
  ctx.novaExecucao();
  const vazia = ctx.apiExcluirPaciente(paciente.id);
  assert.equal(vazia.ok, true, vazia.erro);
  assert.equal(vazia.dados.internacoes_excluidas, 1);
  ctx.novaExecucao();
  assert.equal(ctx.buscarPorId('ADMISSOES', adm.id), null);
  assert.equal(ctx.listar('DESCRICOES_DEMANDA').filter(d => d.admissao_id === adm.id).length, 0, 'Os registros marcados como excluídos saem junto');
  assert.equal(ctx.buscarPorId('PACIENTES', paciente.id), null);
  // Sem internação, exclui.
  ctx.novaExecucao();
  const r = ctx.apiExcluirPaciente(engano.id);
  assert.equal(r.ok, true, r.erro);
  ctx.novaExecucao();
  assert.equal(ctx.buscarPorId('PACIENTES', engano.id), null);
  assert.equal(ctx.apiExcluirPaciente(engano.id).ok, false);
  // Tudo ficou no registro de alterações.
  ctx.novaExecucao();
  const exclusoes = ctx.listar('AUDITORIA').filter(a => a.acao === 'EXCLUSÃO').map(a => a.tabela);
  assert.ok(['PACIENTES', 'ADMISSOES', 'ATENDIMENTOS'].every(t => exclusoes.includes(t)));
});

test('registro de alterações: inclusão, alteração e exclusão com quem e quando; recálculos e configurar ficam de fora', () => {
  const { ctx, google, admitir, atender } = sistemaComAdmissao();
  ctx.novaExecucao();
  const auditoria = () => { ctx.novaExecucao(); return ctx.listar('AUDITORIA'); };
  // O configurar e a preparação do teste (prioridade) não poluem o registro além do que foi feito pela tela.
  const inicio = auditoria().length;
  const p = ctx.apiSalvarPaciente({ prontuario: '4321', nome: 'Sebastião Matias de Lima' }).dados;
  let linhas = auditoria().slice(inicio);
  assert.equal(linhas.length, 1);
  assert.equal(linhas[0].acao, 'INCLUSÃO');
  assert.equal(linhas[0].tabela, 'PACIENTES');
  assert.equal(linhas[0].email, 'coordenacao@exemplo.com');
  assert.equal(linhas[0].paciente_id, p.id);
  assert.match(linhas[0].quando, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  assert.equal(JSON.parse(linhas[0].dados).nome, 'SEBASTIÃO MATIAS DE LIMA');

  ctx.novaExecucao();
  ctx.apiSalvarPaciente({ id: p.id, prontuario: '4321', nome: 'Sebastião Matias de Lima Filho' });
  ctx.novaExecucao();
  ctx.apiSalvarPaciente({ id: p.id, prontuario: '4321', nome: 'Sebastião Matias de Lima Filho' }); // sem mudança: não registra
  linhas = auditoria().slice(inicio);
  assert.equal(linhas.length, 2);
  assert.equal(linhas[1].acao, 'ALTERAÇÃO');
  assert.deepEqual(JSON.parse(linhas[1].dados), { antes: { nome: 'SEBASTIÃO MATIAS DE LIMA' }, depois: { nome: 'SEBASTIÃO MATIAS DE LIMA FILHO' } });

  ctx.novaExecucao();
  assert.equal(ctx.apiExcluirPaciente(p.id).ok, true);
  linhas = auditoria().slice(inicio);
  assert.equal(linhas[2].acao, 'EXCLUSÃO');
  assert.equal(JSON.parse(linhas[2].dados).prontuario, '4321', 'A exclusão guarda o registro inteiro');

  // Atendimento: o registro e as linhas que ele cria; os recálculos de prazo não entram.
  const adm = admitir().dados.admissao;
  const antesAtendimento = auditoria().length;
  atender(adm, { data: '2026-10-13' });
  const doAtendimento = auditoria().slice(antesAtendimento);
  assert.deepEqual([...doAtendimento.map(a => a.acao + ' ' + a.tabela)].sort(),
    ['INCLUSÃO ATENDIMENTOS', 'INCLUSÃO DESCRICOES_DEMANDA', 'ALTERAÇÃO ADMISSOES'].sort());
  assert.ok(doAtendimento.every(a => a.admissao_id === adm.id));

  // A consulta: só a coordenação; mostra o nome do paciente mesmo depois de excluído.
  ctx.novaExecucao();
  const h = ctx.apiHistoricoAlteracoes({ desde: '2026-01-01', ate: '2099-12-31' });
  assert.equal(h.ok, true, h.erro);
  const exclusao = h.dados.itens.find(i => i.acao === 'EXCLUSÃO');
  assert.equal(exclusao.paciente_nome, 'SEBASTIÃO MATIAS DE LIMA FILHO');
  assert.equal(exclusao.prontuario, '4321');
  assert.equal(exclusao.tabela_nome, 'Paciente');
  assert.equal(exclusao.profissional_nome, ctx.listar('PROFISSIONAIS')[0].nome);
  const alteracao = h.dados.itens.find(i => i.acao === 'ALTERAÇÃO' && i.tabela === 'PACIENTES');
  assert.equal(alteracao.resumo, 'nome: SEBASTIÃO MATIAS DE LIMA → SEBASTIÃO MATIAS DE LIMA FILHO');
  assert.ok(h.dados.itens[0].quando >= h.dados.itens.at(-1).quando, 'Do mais recente para o mais antigo');
  assert.ok(h.dados.itens.some(i => i.tabela === 'ATENDIMENTOS' && i.paciente_nome === 'FRANCISCA KELYANE'));
  ctx.novaExecucao();
  google.sessao.email = 'ninguem@exemplo.com';
  assert.equal(ctx.apiHistoricoAlteracoes({}).ok, false);
  google.sessao.email = 'coordenacao@exemplo.com';

  // As telas do dia a dia não leem a AUDITORIA, que só cresce.
  const batchGet = google.globais.Sheets.Spreadsheets.Values.batchGet;
  const lidas = [];
  google.globais.Sheets.Spreadsheets.Values.batchGet = (id, o) => { lidas.push(...o.ranges); return batchGet(id, o); };
  ctx.novaExecucao();
  ctx.apiGestao({});
  assert.equal(lidas.some(r => r.includes('AUDITORIA')), false);
  google.globais.Sheets.Spreadsheets.Values.batchGet = batchGet;
});

test('registro de alterações: banco antigo sem a aba AUDITORIA cria a aba na primeira gravação', () => {
  const { ctx, google } = carregarSistema();
  ctx.configurar();
  google.planilha.deleteSheet(google.planilha.getSheetByName('AUDITORIA'));
  ctx.novaExecucao();
  const r = ctx.apiSalvarPaciente({ prontuario: '77', nome: 'Paciente Novo' });
  assert.equal(r.ok, true, r.erro);
  ctx.novaExecucao();
  assert.equal(ctx.listar('PACIENTES').length, 1);
  assert.equal(ctx.listar('AUDITORIA').length, 1);
  assert.equal(google.planilha.getSheetByName('AUDITORIA').linhas[0][0], 'id');
});

test('paciente: trocar nome e prontuário de quem tem internação é recusado (seria trocar de pessoa)', () => {
  const { ctx, admitir, paciente } = sistemaComAdmissao();
  admitir();
  ctx.novaExecucao();
  const troca = ctx.apiSalvarPaciente({ id: paciente.id, prontuario: '888888', nome: 'Outra Pessoa' });
  assert.equal(troca.ok, false);
  assert.match(troca.erro, /trocaria o nome e o prontuário de FRANCISCA KELYANE, que tem 1 internação/);
  ctx.novaExecucao();
  assert.equal(ctx.buscarPorId('PACIENTES', paciente.id).nome, 'FRANCISCA KELYANE', 'Nada muda quando recusa');
  // Corrigir um de cada vez continua possível.
  ctx.novaExecucao();
  assert.equal(ctx.apiSalvarPaciente({ id: paciente.id, prontuario: '161349', nome: 'Francisca Kelyane Diniz' }).ok, true);
  ctx.novaExecucao();
  assert.equal(ctx.apiSalvarPaciente({ id: paciente.id, prontuario: '161350', nome: 'Francisca Kelyane Diniz' }).ok, true);
  // Sem internação, a correção completa é aceita.
  ctx.novaExecucao();
  const sem = ctx.apiSalvarPaciente({ prontuario: '777', nome: 'Nome Errado' }).dados;
  ctx.novaExecucao();
  assert.equal(ctx.apiSalvarPaciente({ id: sem.id, prontuario: '778', nome: 'Nome Certo' }).ok, true);
});

test('painel e Início: o prazo do 1º atendimento não marca atrasado; o compilado continua contando pela admissão', () => {
  const sis = sistemaComAdmissao();
  const { ctx, admitir } = sis;
  // Admitido em 09/10, hoje 20/10: o prazo de 3 dias úteis da admissão (15/10) já passou.
  const adm = admitir().dados.admissao;
  ctx.novaExecucao();
  let g = ctx.apiGestao({}).dados;
  let item = g.itens.find(i => i.id === adm.id);
  assert.equal(item.prazos.primeiro.estado, 'PENDENTE');
  assert.equal(item.prazos.primeiro.situacao, 'ATRASADO', 'O cálculo do 1º atendimento continua existindo');
  assert.equal(item.prazos.proximo, null, 'Sem pedido nem atendimento: nenhum prazo no dia a dia');
  assert.equal(g.resumo.atrasados, 0);
  assert.equal(g.resumo.aguardando_primeiro, 1);
  // Com interconsulta aberta, o próximo prazo é o dela.
  solicitar(sis, adm, { data_solicitacao: '2026-10-20', hora_solicitacao: '08:00' });
  ctx.novaExecucao();
  g = ctx.apiGestao({}).dados;
  item = g.itens.find(i => i.id === adm.id);
  assert.equal(item.prazos.proximo.tipo, 'INTERCONSULTA');
  assert.equal(item.prazos.proximo.situacao, 'VENCE AMANHÃ');
  assert.equal(g.resumo.atrasados, 0);
  // O compilado e a admissão seguem com o 1º atendimento contado da admissão.
  ctx.novaExecucao();
  assert.equal(ctx.buscarPorId('ADMISSOES', adm.id).primeiro_no_prazo, 'NÃO');
  const c = ctx.apiCompilado({ ano: '2026', mes: '10', eixo: 'UNIDADE' }).dados;
  assert.equal(c.secoes.find(s => s.titulo.startsWith('1º atendimento')).linhas.find(l => l.rotulo === 'FORA DO PRAZO').total, 1);
});

test('sem internet: o mesmo envio de atendimento (id_envio) chegando duas vezes grava uma vez só', () => {
  const { ctx, admitir } = sistemaComAdmissao();
  const adm = admitir().dados.admissao;
  const outra = (() => {
    ctx.novaExecucao();
    const p2 = ctx.apiSalvarPaciente({ prontuario: '222', nome: 'Outro Paciente' }).dados;
    ctx.novaExecucao();
    return ctx.apiSalvarEntradaAdmissao({ paciente_id: p2.id, data_admissao: '2026-10-15', unidade_id: ctx.listar('UNIDADES')[0].id }).dados.admissao;
  })();
  const j = ctx.listar('JUSTIFICATIVAS').find(x => x.nome === 'POUCOS RECURSOS DE ENFRENTAMENTO');
  const envio = { admissao_id: adm.id, data: '2026-10-14', hora: '10:00', publico: 'PACIENTE', tipo_atendimento: 'BUSCA ATIVA',
    justificativa_id: j.id, descricao_demanda: 'HUMOR DEPRIMIDO OU ANSIOSO', observacao: 'Paciente acolhida', id_envio: 'a1b2c3d4e5f60718293a' };
  ctx.novaExecucao();
  const r1 = ctx.apiRegistrarAtendimento(envio);
  assert.equal(r1.ok, true, r1.erro);
  assert.equal(r1.dados.atendimentos[0].id, 'a1b2c3d4e5f60718293a');
  ctx.novaExecucao();
  const r2 = ctx.apiRegistrarAtendimento(envio);
  assert.equal(r2.ok, true, r2.erro);
  ctx.novaExecucao();
  assert.equal(ctx.listar('ATENDIMENTOS').length, 1, 'O reenvio não duplica');
  assert.equal(ctx.listar('DESCRICOES_DEMANDA').filter(d => !d.excluido_em).length, 1);
  ctx.novaExecucao();
  assert.match(ctx.apiRegistrarAtendimento({ observacao: 'Observação de teste', ...envio, admissao_id: outra.id }).erro, /já usada em outra internação/);
  ctx.novaExecucao();
  assert.match(ctx.apiRegistrarAtendimento({ observacao: 'Observação de teste', ...envio, id_envio: 'x; drop' }).erro, /inválida/);
  // Sem id_envio, continua como antes.
  ctx.novaExecucao();
  assert.equal(ctx.apiRegistrarAtendimento({ observacao: 'Observação de teste', ...envio, id_envio: '', hora: '11:00' }).ok, true);
  ctx.novaExecucao();
  assert.equal(ctx.listar('ATENDIMENTOS').length, 2);
});

test('sem internet: cadastro de paciente e interconsulta reenviados com o mesmo id_envio gravam uma vez só', () => {
  const sis = sistemaComAdmissao();
  const { ctx, admitir } = sis;
  const novo = { prontuario: '445566', nome: 'Paciente da Fila', id_envio: 'f0f1f2f3f4f5f6f7f8f9' };
  ctx.novaExecucao();
  const p1 = ctx.apiSalvarPaciente(novo);
  assert.equal(p1.ok, true, p1.erro);
  assert.equal(p1.dados.id, 'f0f1f2f3f4f5f6f7f8f9');
  ctx.novaExecucao();
  const p2 = ctx.apiSalvarPaciente(novo);
  assert.equal(p2.ok, true, 'O reenvio não acusa prontuário repetido: ' + p2.erro);
  assert.equal(p2.dados.id, p1.dados.id);
  ctx.novaExecucao();
  assert.equal(ctx.listar('PACIENTES').filter(p => p.prontuario === '445566').length, 1);
  // Outro cadastro com o mesmo prontuário (envio diferente) continua barrado.
  ctx.novaExecucao();
  assert.match(ctx.apiSalvarPaciente({ prontuario: '445566', nome: 'Outro', id_envio: 'aaaabbbbccccddddeeee' }).erro, /Já existe paciente/);

  const adm = admitir().dados.admissao;
  const motivo = ctx.listar('MOTIVOS_SOLICITACAO').find(m => m.nome === 'RISCO DE SUICÍDIO');
  const pedido = { admissao_id: adm.id, motivo_solicitacao_id: motivo.id, data_solicitacao: '2026-10-19', hora_solicitacao: '08:00',
    para_quem: 'PACIENTE', id_envio: '0123456789abcdef0123' };
  ctx.novaExecucao();
  assert.equal(ctx.apiRegistrarInterconsulta(pedido).ok, true);
  ctx.novaExecucao();
  const de = ctx.apiRegistrarInterconsulta(pedido);
  assert.equal(de.ok, true, de.erro);
  ctx.novaExecucao();
  assert.equal(ctx.listar('INTERCONSULTAS').filter(i => i.admissao_id === adm.id).length, 1, 'A solicitação não é duplicada');
  assert.equal(ctx.buscarPorId('INTERCONSULTAS', '0123456789abcdef0123').prioridade_solicitacao, 'ALTA');
});

test('sem internet: admissão nova reenviada não duplica; paciente da fila e admissão chegam em ordem e ficam ligados', () => {
  const { ctx, unidade } = sistemaComAdmissao();
  // Na fila: primeiro o cadastro do paciente (id gerado na tela), depois a admissão que já aponta para ele.
  const paciente = { prontuario: '909090', nome: 'Paciente Da Fila', id_envio: '1111aaaa2222bbbb3333' };
  const admissao = { paciente_id: '1111aaaa2222bbbb3333', data_admissao: '2026-10-19', unidade_id: unidade.id, observacoes: 'sem internet',
    id_envio: '4444cccc5555dddd6666' };
  ctx.novaExecucao();
  assert.equal(ctx.apiSalvarPaciente(paciente).ok, true);
  ctx.novaExecucao();
  const a1 = ctx.apiSalvarEntradaAdmissao(admissao);
  assert.equal(a1.ok, true, a1.erro);
  assert.equal(a1.dados.admissao.id, '4444cccc5555dddd6666');
  assert.equal(a1.dados.paciente.nome, 'PACIENTE DA FILA');
  // O reenvio devolve a mesma admissão (sem acusar "já existe admissão aberta").
  ctx.novaExecucao();
  const a2 = ctx.apiSalvarEntradaAdmissao(admissao);
  assert.equal(a2.ok, true, a2.erro);
  assert.equal(a2.dados.admissao.id, a1.dados.admissao.id);
  ctx.novaExecucao();
  assert.equal(ctx.listar('ADMISSOES').filter(a => a.paciente_id === '1111aaaa2222bbbb3333').length, 1);
  // Se a admissão chegasse antes do paciente, seria recusada, sem gravar nada.
  ctx.novaExecucao();
  const fora = ctx.apiSalvarEntradaAdmissao({ ...admissao, paciente_id: '9999eeee9999eeee9999', id_envio: '7777ffff7777ffff7777' });
  assert.equal(fora.ok, false);
  assert.match(fora.erro, /Paciente não encontrado/);
});

test('atendimento: a observação é obrigatória', () => {
  const { ctx, admitir, j } = sistemaComAdmissao();
  const adm = admitir().dados.admissao;
  const base = { admissao_id: adm.id, data: '2026-10-14', hora: '10:00', publico: 'PACIENTE', tipo_atendimento: 'BUSCA ATIVA',
    justificativa_id: j.id, descricao_demanda: 'HUMOR DEPRIMIDO OU ANSIOSO' };
  for (const observacao of [undefined, '', '   ']) {
    ctx.novaExecucao();
    const r = ctx.apiRegistrarAtendimento({ ...base, observacao });
    assert.equal(r.ok, false);
    assert.match(r.erro, /Preencha a observação do atendimento/);
  }
  ctx.novaExecucao();
  assert.equal(ctx.listar('ATENDIMENTOS').length, 0);
  ctx.novaExecucao();
  assert.equal(ctx.apiRegistrarAtendimento({ ...base, observacao: 'Paciente acolhida' }).ok, true);
});

test('desfechos: evasão hospitalar e alta a pedido entram no banco novo e em bancos antigos, sem duplicar', () => {
  const { ctx } = carregarSistema();
  ctx.configurar();
  ctx.novaExecucao();
  const nomes = () => { ctx.novaExecucao(); return ctx.listar('DESFECHOS').map(d => d.nome); };
  assert.ok(nomes().includes('EVASÃO HOSPITALAR') && nomes().includes('ALTA A PEDIDO'));
  assert.equal(ctx.listar('DESFECHOS').find(d => d.nome === 'ALTA A PEDIDO').encerra_admissao, 'SIM');
  // Banco de antes: só os seis antigos.
  ctx.comTrava(() => ['EVASÃO HOSPITALAR', 'ALTA A PEDIDO'].forEach(n => ctx.excluir('DESFECHOS', ctx.listar('DESFECHOS').find(d => d.nome === n).id)));
  assert.equal(nomes().length, 6);
  ctx.novaExecucao();
  ctx.configurar();
  assert.equal(nomes().length, 8);
  ctx.novaExecucao();
  ctx.configurar();
  assert.equal(nomes().length, 8, 'Rodar de novo não duplica');
});

test('desfazer desfecho: alta lançada no paciente errado volta ao acompanhamento; só o autor ou a coordenação', () => {
  const sis = sistemaComAdmissao();
  const { ctx, google, admitir, atender, desfecho } = sis;
  const adm = admitir().dados.admissao;
  atender(adm, { data: '2026-10-14' });
  ctx.novaExecucao();
  assert.equal(ctx.apiDesfazerDesfecho(adm.id).erro, 'Esta internação não tem desfecho para desfazer.');
  ctx.novaExecucao();
  const alta = ctx.apiSalvarDesfechoAdmissao({ id: adm.id, desfecho_id: desfecho('ALTA').id, data_desfecho: '2026-10-16' });
  assert.equal(alta.dados.admissao.status, 'ENCERRADA');
  ctx.novaExecucao();
  const r = ctx.apiDesfazerDesfecho(adm.id);
  assert.equal(r.ok, true, r.erro);
  assert.equal(r.dados.admissao.status, 'EM ACOMPANHAMENTO');
  assert.equal(r.dados.admissao.desfecho_id, '');
  assert.equal(r.dados.desfechos.length, 0, 'O lançamento do desfecho sai do histórico');
  assert.equal(r.dados.atendimentos.length, 1, 'Atendimentos e demais registros ficam');
  ctx.novaExecucao();
  const exclusoes = ctx.listar('AUDITORIA').filter(a => a.acao === 'EXCLUSÃO' && a.tabela === 'DESFECHOS_REGISTRADOS');
  assert.equal(exclusoes.length, 1, 'Fica no registro de alterações');
  // Outra profissional (não é autora nem coordenação) não desfaz.
  ctx.novaExecucao();
  ctx.apiSalvarDesfechoAdmissao({ id: adm.id, desfecho_id: desfecho('ALTA').id, data_desfecho: '2026-10-16' });
  ctx.novaExecucao();
  ctx.comTrava(() => ctx.inserir('PROFISSIONAIS', { nome: 'OUTRA', email: 'outra@exemplo.com', categoria: 'PROFISSIONAL DA EMPRESA', perfil: 'PROFISSIONAL', ativo: 'SIM' }));
  google.sessao.email = 'outra@exemplo.com';
  ctx.novaExecucao();
  assert.match(ctx.apiDesfazerDesfecho(adm.id).erro, /Só quem registrou ou a coordenação/);
  google.sessao.email = 'coordenacao@exemplo.com';
  ctx.novaExecucao();
  assert.equal(ctx.apiDesfazerDesfecho(adm.id).ok, true);
  // Se já há outra internação aberta do paciente, não reabre a antiga (a regra de sempre).
  ctx.novaExecucao();
  ctx.apiSalvarDesfechoAdmissao({ id: adm.id, desfecho_id: desfecho('ALTA').id, data_desfecho: '2026-10-16' });
  ctx.novaExecucao();
  ctx.apiSalvarEntradaAdmissao({ paciente_id: adm.paciente_id, data_admissao: '2026-10-19', unidade_id: ctx.listar('UNIDADES')[0].id });
  ctx.novaExecucao();
  assert.match(ctx.apiDesfazerDesfecho(adm.id).erro, /já tem uma admissão aberta/);
});

test('configurar: colunas de número (quantidade) não recebem formato de texto e o formato existente não é tocado', () => {
  const { ctx, google } = carregarSistema();
  ctx.configurar();
  const aba = google.planilha.getSheetByName('ATENDIMENTOS');
  const coluna = nome => ctx.TABELAS.ATENDIMENTOS.indexOf(nome) + 1;
  assert.equal(aba.formatos[coluna('id')], '@');
  assert.equal(aba.formatos[coluna('data')], '@');
  assert.equal(aba.formatos[coluna('observacao')], '@');
  assert.equal(aba.formatos[coluna('quantidade')], undefined, 'quantidade (coluna G) fica fora do formato de texto');
  assert.equal(coluna('quantidade'), 7);
  // A coordenação deixou a coluna como número; rodar o configurar de novo não muda isso.
  aba.formatos[coluna('quantidade')] = '0';
  ctx.novaExecucao();
  ctx.configurar();
  assert.equal(aba.formatos[coluna('quantidade')], '0');
  assert.equal(aba.formatos[coluna('id')], '@');
  // As outras abas com quantidade seguem a mesma regra.
  for (const t of ['ATIVIDADES', 'REUNIOES', 'GERENCIAIS']) {
    assert.equal(google.planilha.getSheetByName(t).formatos[ctx.TABELAS[t].indexOf('quantidade') + 1], undefined, t);
  }
});

test('atendimento à família: a quantidade é gravada na planilha como número, não como texto', () => {
  const { ctx, google, admitir, atender } = sistemaComAdmissao();
  const adm = admitir().dados.admissao;
  assert.equal(atender(adm, { data: '2026-10-14', publico: 'FAMÍLIA', quantidade: '3' }).ok, true);
  const aba = google.planilha.getSheetByName('ATENDIMENTOS');
  const q = aba.linhas[1][ctx.TABELAS.ATENDIMENTOS.indexOf('quantidade')];
  assert.equal(q, 3);
  assert.equal(typeof q, 'number');
});

test('"AÇÃO DE HUMANIZAÇÃO" fica nas atividades de equipe (com unidade) e sai das gerenciais, em banco novo e em uso', () => {
  const { ctx } = carregarSistema();
  ctx.configurar();
  const lista = (nome) => { ctx.novaExecucao(); return ctx.listar('LISTAS').filter(l => l.lista === nome); };
  const hum = (nome) => lista(nome).filter(l => l.valor === 'AÇÃO DE HUMANIZAÇÃO');
  assert.equal(hum('REUNIAO_EQUIPE').length, 1);
  assert.equal(hum('REUNIAO_EQUIPE')[0].ativo, 'SIM');
  assert.equal(hum('ATIVIDADE_GERENCIAL').length, 0, 'Banco novo não tem o item nas gerenciais');
  // Banco de antes: o item nas gerenciais (versão de hoje cedo) e ausente das atividades de equipe.
  ctx.comTrava(() => {
    ctx.excluir('LISTAS', hum('REUNIAO_EQUIPE')[0].id);
    ctx.inserir('LISTAS', { lista: 'ATIVIDADE_GERENCIAL', valor: 'AÇÃO DE HUMANIZAÇÃO', ordem: 99, ativo: 'SIM' });
  });
  ctx.novaExecucao();
  const g = ctx.apiRegistrarGerencial({ data: '2026-12-03', tipo: 'AÇÃO DE HUMANIZAÇÃO', quantidade: '1' });
  assert.equal(g.ok, true, g.erro);
  const antesEquipe = lista('REUNIAO_EQUIPE').length;
  ctx.novaExecucao();
  ctx.configurar();
  assert.equal(lista('REUNIAO_EQUIPE').length, antesEquipe + 1);
  const nova = hum('REUNIAO_EQUIPE')[0];
  assert.equal(nova.ativo, 'SIM');
  assert.equal(Number(nova.ordem), Math.max(...lista('REUNIAO_EQUIPE').filter(l => l.id !== nova.id).map(l => Number(l.ordem))) + 1, 'Entra no fim da lista');
  assert.equal(hum('ATIVIDADE_GERENCIAL')[0].ativo, 'NÃO', 'Sai das opções das gerenciais');
  ctx.novaExecucao();
  ctx.configurar();
  assert.equal(lista('REUNIAO_EQUIPE').length, antesEquipe + 1, 'Rodar de novo não duplica');
  // Registro com a unidade e compilado.
  ctx.novaExecucao();
  const unidade = ctx.listar('UNIDADES')[0];
  const r = ctx.apiRegistrarReuniao({ data: '2026-12-04', unidade_id: unidade.id, tipo: 'AÇÃO DE HUMANIZAÇÃO', quantidade: '2' });
  assert.equal(r.ok, true, r.erro);
  ctx.novaExecucao();
  assert.equal(ctx.apiRegistrarGerencial({ data: '2026-12-04', tipo: 'AÇÃO DE HUMANIZAÇÃO', quantidade: '1' }).ok, false, 'Não aceita mais como gerencial');
  ctx.novaExecucao();
  const c = ctx.apiCompilado({ ano: '2026', mes: '12', eixo: 'UNIDADE', grupo: 'TODOS' }).dados;
  const linha = c.secoes.find(s => s.titulo === 'Atividades de equipe').linhas.find(l => l.rotulo === 'AÇÃO DE HUMANIZAÇÃO');
  assert.equal(linha.total, 2);
  assert.equal(linha.valores[c.colunas.findIndex(col => col.chave === String(unidade.id))], 2, 'Conta na unidade');
  const antiga = c.secoes.find(s => s.titulo === 'Atividades gerenciais').linhas.find(l => l.rotulo === 'AÇÃO DE HUMANIZAÇÃO');
  assert.equal(antiga.total, 1, 'O registro antigo como gerencial continua contado');
});

test('retomada registrada com a data de hoje por engano: a coordenação corrige a data e o atendimento entra (caso de 08/12)', () => {
  const { ctx, google, admitir, atender, desfecho, paciente } = sistemaComAdmissao();
  const adm = admitir().dados.admissao;
  assert.equal(atender(adm).ok, true);
  ctx.novaExecucao();
  assert.equal(ctx.apiSalvarDesfechoAdmissao({ id: adm.id, desfecho_id: desfecho('ALTA PSICOLÓGICA').id, data_desfecho: '2026-10-15' }).ok, true);
  // Retomada de 16/10 lançada em 19/10 com a data do dia.
  ctx.novaExecucao();
  assert.equal(ctx.apiRetomarAcompanhamento({ id: adm.id, data: '2026-10-19' }).ok, true);
  const recusado = atender(adm, { data: '2026-10-16', hora: '23:59' });
  assert.match(recusado.erro, /antes da retomada do acompanhamento \(19\/10\/2026\)/, 'A mensagem mostra a data que o sistema tem');

  // Só a coordenação corrige.
  ctx.comTrava(() => ctx.inserir('PROFISSIONAIS', { nome: 'RENATA', email: 'renata@exemplo.com', categoria: 'PROFISSIONAL DA EMPRESA', perfil: 'PROFISSIONAL', ativo: 'SIM' }));
  google.sessao.email = 'renata@exemplo.com';
  ctx.novaExecucao();
  assert.match(ctx.apiCorrigirDataRetomada({ id: adm.id, data: '2026-10-16' }).erro, /Somente a coordenação/);
  google.sessao.email = 'coordenacao@exemplo.com';

  ctx.novaExecucao();
  assert.match(ctx.apiCorrigirDataRetomada({ id: adm.id, data: '2026-10-14' }).erro, /antes do desfecho anterior \(15\/10\/2026\)/);
  ctx.novaExecucao();
  assert.match(ctx.apiCorrigirDataRetomada({ id: adm.id, data: '2026-10-21' }).erro, /futuro/);
  ctx.novaExecucao();
  const r = ctx.apiCorrigirDataRetomada({ id: adm.id, data: '2026-10-16' });
  assert.equal(r.ok, true, r.erro);
  assert.equal(r.dados.admissao.retomado_em, '2026-10-16');
  assert.match(r.dados.admissao.observacoes, /retomado em 16\/10\/2026/);
  assert.doesNotMatch(r.dados.admissao.observacoes, /19\/10\/2026/);

  const ok = atender(adm, { data: '2026-10-16', hora: '23:59' });
  assert.equal(ok.ok, true, ok.erro);
  ctx.novaExecucao();
  assert.match(ctx.apiCorrigirDataRetomada({ id: adm.id, data: '2026-10-17' }).erro, /depois do primeiro atendimento registrado após ela \(16\/10\/2026\)/);

  // Histórico e registro de alterações.
  ctx.novaExecucao();
  const eventos = ctx.apiHistoricoPaciente(paciente.id).dados.internacoes[0].eventos;
  assert.deepEqual(eventos.filter(e => e.tipo === 'RETOMADA').map(e => e.data).join(), '2026-10-16');
  const alteracao = ctx.listar('AUDITORIA').find(a => a.tabela === 'ADMISSOES' && a.acao === 'ALTERAÇÃO' && String(a.dados).includes('2026-10-16'));
  assert.ok(alteracao, 'A correção fica no registro de alterações');
  assert.equal(alteracao.email, 'coordenacao@exemplo.com');
});

test('histórico: a data da última retomada vale pelo retomado_em, mesmo com a nota editada à mão', () => {
  const { ctx, admitir, atender, desfecho, paciente } = sistemaComAdmissao();
  const adm = admitir().dados.admissao;
  atender(adm);
  ctx.novaExecucao();
  ctx.apiSalvarDesfechoAdmissao({ id: adm.id, desfecho_id: desfecho('ALTA PSICOLÓGICA').id, data_desfecho: '2026-10-15' });
  ctx.novaExecucao();
  ctx.apiRetomarAcompanhamento({ id: adm.id, data: '2026-10-19' });
  ctx.novaExecucao();
  const atual = ctx.buscarPorId('ADMISSOES', adm.id);
  ctx.comTrava(() => ctx.atualizar('ADMISSOES', adm.id, { observacoes: atual.observacoes.replace('19/10/2026', '16/10/2026') }));
  ctx.novaExecucao();
  const eventos = ctx.apiHistoricoPaciente(paciente.id).dados.internacoes[0].eventos;
  assert.equal(eventos.filter(e => e.tipo === 'RETOMADA').map(e => e.data).join(), '2026-10-19');
});

test('coordenação corrige data e hora do atendimento: interconsulta, descrição da demanda, ciclo e permissões', () => {
  const sis = sistemaComAdmissao();
  const { ctx, google, admitir, atender, desfecho } = sis;
  const adm = admitir().dados.admissao;
  const i = solicitar(sis, adm, { data_solicitacao: '2026-10-19', hora_solicitacao: '08:00' }).dados.interconsultas[0];
  const primeiro = atender(adm, { data: '2026-10-19', hora: '10:00', interconsulta_id: i.id }).dados.atendimentos[0];
  const segundo = atender(adm, { data: '2026-10-20', hora: '10:00' }).dados.atendimentos.find(a => a.id !== primeiro.id);
  const corrigir = (at, data, hora) => { ctx.novaExecucao(); return ctx.apiCorrigirDataAtendimento({ id: at.id, data, hora }); };

  assert.match(corrigir(primeiro, '2026-10-19', '07:00').erro, /antes da solicitação \(19\/10\/2026 08:00\)/);
  assert.match(corrigir(segundo, '2026-10-21', '10:00').erro, /futuro/);
  assert.match(corrigir(segundo, '2026-10-08', '10:00').erro, /antes da admissão/);
  assert.match(corrigir(segundo, '2026-10-20', '').erro, /Informe a hora/);

  ctx.comTrava(() => ctx.inserir('PROFISSIONAIS', { nome: 'PSI', email: 'psi@exemplo.com', categoria: 'PROFISSIONAL DA EMPRESA', perfil: 'PROFISSIONAL', ativo: 'SIM' }));
  google.sessao.email = 'psi@exemplo.com';
  assert.match(corrigir(segundo, '2026-10-19', '09:00').erro, /Somente a coordenação/);
  google.sessao.email = 'coordenacao@exemplo.com';

  // O 1º atendimento passa para depois do segundo: a descrição inicial acompanha quem ficou em primeiro.
  const r = corrigir(primeiro, '2026-10-20', '11:00');
  assert.equal(r.ok, true, r.erro);
  const corrigido = r.dados.atendimentos.find(a => a.id === primeiro.id);
  assert.equal(corrigido.data, '2026-10-20');
  assert.equal(corrigido.hora, '11:00');
  assert.equal(r.dados.admissao.primeiro_atendimento, '2026-10-20');
  ctx.novaExecucao();
  const avaliacao = ctx.listar('DESCRICOES_DEMANDA').filter(d => d.admissao_id === adm.id && d.origem === 'AVALIAÇÃO');
  assert.equal(avaliacao.length, 1);
  assert.equal(avaliacao[0].atendimento_id, segundo.id);
  assert.equal(ctx.normalizarHora(avaliacao[0].hora), '10:00');
  ctx.novaExecucao();
  const resp = ctx.listarInterconsultas_().find(x => x.id === i.id);
  assert.equal(resp.momento_resposta, '2026-10-20 11:00', 'A interconsulta passa a ter a resposta na nova data');
  ctx.novaExecucao();
  assert.ok(ctx.listar('AUDITORIA').some(a => a.tabela === 'ATENDIMENTOS' && a.acao === 'ALTERAÇÃO' && a.registro_id === primeiro.id));

  // Depois de uma retomada, o atendimento do novo ciclo não volta para antes dela (e o antigo não passa para depois).
  ctx.novaExecucao();
  vm.runInContext("hoje = function () { return '2026-10-26'; }; agora = function () { return '2026-10-26 12:00'; }", ctx);
  ctx.apiSalvarDesfechoAdmissao({ id: adm.id, desfecho_id: desfecho('ALTA PSICOLÓGICA').id, data_desfecho: '2026-10-21' });
  ctx.novaExecucao();
  ctx.apiRetomarAcompanhamento({ id: adm.id, data: '2026-10-23' });
  const novo = atender(adm, { data: '2026-10-24', hora: '09:00' }).dados.atendimentos.find(a => a.data === '2026-10-24');
  assert.match(corrigir(novo, '2026-10-22', '09:00').erro, /antes da retomada do acompanhamento \(23\/10\/2026\)/);
  assert.match(corrigir(segundo, '2026-10-22', '09:00').erro, /antes da retomada do acompanhamento e não pode passar de 21\/10\/2026/);
  assert.equal(corrigir(novo, '2026-10-23', '15:00').ok, true);
});
