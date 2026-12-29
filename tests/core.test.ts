import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  activateOfficeFromOrderIdempotent,
  addTeamMemberToOffice,
  adminSetOfficeStatus,
  appendAccessLog,
  authenticateByEmailAndPassword,
  claimAdminBootstrap,
  completeOfficeRegistrationWithTotp,
  confirmPasswordReset,
  countCasesByOffice,
  createDirectDemoSession,
  deleteCaseForOffice,
  getAccessLogsByOffice,
  getAdminOverview,
  getCaseByIdForOffice,
  getCasesByOffice,
  getDeadlinesByOffice,
  getOfficeById,
  needsAdminBootstrap,
  resetDemoDataToDefault,
  revokeSession,
  saveCaseEncrypted,
  saveDeadline,
  savePurchaseOrder,
  startOfficeRegistration,
  verifyTwoFactorChallenge,
} from '../src/server/store.ts';
import { computeTotpAt } from '../src/server/totp.ts';
import {
  LGPD_TERM_CURRENT,
  PRODUCT_PRICE_CENTS,
  type ConfirmedDeadline,
  type LegalCase,
  type PurchaseOrder,
} from '../src/types.ts';
import { buildPixPayload, buildQrMatrix } from '../src/utils/pix.ts';

function currentTotp(secret: string): string {
  const step = Math.floor(Date.now() / 1000 / 30);
  return computeTotpAt(secret, step);
}

test('cadastro com TOTP 2FA real, login padrão, entrada demo direta sem código e bootstrap Admin', () => {
  resetDemoDataToDefault();

  // Entrada direta na demonstração sem exibir código 2FA
  const directDemo = createDirectDemoSession();
  assert.ok(directDemo);
  assert.equal(directDemo.session.isDemoMode, true);
  assert.equal(directDemo.office.id, 'office-silva-rocha');

  // Cadastro gratuito de novo escritório com TOTP real
  const regStart = startOfficeRegistration({
    officeName: 'Advocacia Teste TOTP (Fictício)',
    lawyerName: 'Dra. Marina Costa',
    oab: 'OAB/SP 123.456',
    email: 'marina@teste.ficticio.br',
    ownerDocument: '12345678901',
    password: 'senhaForte2026',
    intendedFlow: 'demo',
  });
  assert.ok(regStart.registrationId && regStart.totpSecret && regStart.otpauthUri);

  // Código TOTP errado falha
  const badReg = completeOfficeRegistrationWithTotp(regStart.registrationId, '000000');
  assert.ok(badReg.error);

  // Código TOTP válido conclui cadastro em modo demo (limite 1 atendimento)
  const validCode = currentTotp(regStart.totpSecret);
  const regDone = completeOfficeRegistrationWithTotp(regStart.registrationId, validCode);
  assert.ok(regDone.session && regDone.office && regDone.lawyer);
  assert.equal(regDone.office.status, 'demo');
  assert.equal(regDone.office.demoCaseLimit, 1);

  // Login com senha + TOTP real
  const badPass = authenticateByEmailAndPassword('marina@teste.ficticio.br', 'errada');
  assert.ok(badPass.error);

  const loginStep1 = authenticateByEmailAndPassword('marina@teste.ficticio.br', 'senhaForte2026');
  assert.ok(loginStep1.challengeId);
  const loginStep2 = verifyTwoFactorChallenge(loginStep1.challengeId, currentTotp(regStart.totpSecret));
  assert.ok(loginStep2.session);
  assert.equal(loginStep2.office?.id, regDone.office.id);

  // Admin bootstrap (when no ADMIN_BOOTSTRAP_PASSWORD env was set)
  if (needsAdminBootstrap()) {
    const claimed = claimAdminBootstrap('adminSenhaSegura123');
    assert.ok(claimed && claimed.totpSecret);
    const adminChallenge = authenticateByEmailAndPassword('comercial@avatix.com.br', 'adminSenhaSegura123');
    assert.ok(adminChallenge.challengeId && adminChallenge.isAdmin);
    const adminSession = verifyTwoFactorChallenge(
      adminChallenge.challengeId,
      currentTotp(claimed.totpSecret)
    );
    assert.equal(adminSession.session?.isAdmin, true);
  }

  resetDemoDataToDefault();
});

test('persistência em disco mantém caso criado, revisão e prazo após logout e novo login', () => {
  resetDemoDataToDefault();
  const initialCount = getCasesByOffice('office-silva-rocha').length;
  assert.equal(initialCount, 1);

  const session1 = createDirectDemoSession()!;

  const newCase: LegalCase = {
    id: 'caso-persistencia-teste',
    officeId: session1.office.id,
    clientName: 'Cliente Teste Persistência (Fictício)',
    clientPhone: '(19) 99999-8888',
    clientEmail: 'teste@exemplo.ficticio.br',
    clientDocumentMasked: '***.111.222-**',
    consent: {
      granted: true,
      grantedAt: new Date().toISOString(),
      channel: 'WhatsApp',
      purposeSummary: LGPD_TERM_CURRENT.purposeDefault,
      recordedBy: session1.lawyer.name,
      termVersion: LGPD_TERM_CURRENT.version,
      termDate: LGPD_TERM_CURRENT.date,
    },
    inputMode: 'texto',
    originalNarrative: 'Relato fictício para testar persistência após logout e login.',
    audioFileName: null,
    transcriptText: null,
    intakeSheet: {
      area: 'Direito Cível',
      urgencyLevel: 'normal',
      summary: 'Resumo fictício',
      facts: [{ id: 'f1', description: 'Fato 1', status: 'confirmado_relato' }],
      aiSuggestions: [
        {
          id: 's1',
          text: 'Verificar comprovante citado (sugestão a confirmar)',
          category: 'prova_sugerida',
        },
      ],
      urgencyPoints: [],
      missingInfo: [],
      requiredDocuments: [],
      aiModelUsed: 'gemini-helium',
      generatedAt: new Date().toISOString(),
    },
    attachments: [],
    review: {
      reviewed: true,
      reviewedAt: new Date().toISOString(),
      reviewedBy: session1.lawyer.name,
      reviewerOab: session1.lawyer.oab,
      notes: 'Revisado',
      checklist: {
        factsChecked: true,
        uncertaintiesHandled: true,
        docsChecked: true,
      },
    },
    status: 'revisado',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    encryptionTag: 'AES-256-GCM',
  };

  saveCaseEncrypted(newCase);

  const dl: ConfirmedDeadline = {
    id: 'prazo-persistencia-teste',
    caseId: newCase.id,
    officeId: session1.office.id,
    title: 'Prazo teste persistência',
    dueDate: '2027-01-15',
    deadlineType: 'processual',
    assignedToId: session1.lawyer.id,
    assignedToName: session1.lawyer.name,
    emailNotify: true,
    sourceNote: 'Conferido',
    confirmedBy: session1.lawyer.name,
    confirmedAt: new Date().toISOString(),
    completed: false,
    alertsAck: { days7: false, days3: false, days1: false },
  };
  saveDeadline(dl);

  // Logout & novo login
  revokeSession(session1.session.token);
  const session2 = createDirectDemoSession()!;
  const casesAfterLogin = getCasesByOffice(session2.office.id);
  const deadlinesAfterLogin = getDeadlinesByOffice(session2.office.id);

  assert.equal(casesAfterLogin.length, 2);
  const found = casesAfterLogin.find((c) => c.id === 'caso-persistencia-teste');
  assert.ok(found);
  assert.equal(found.review.reviewed, true);
  assert.equal(found.intakeSheet.aiSuggestions.length, 1);
  assert.ok(deadlinesAfterLogin.some((d) => d.id === 'prazo-persistencia-teste'));

  const storePath = path.resolve(process.cwd(), 'data', 'justriagem-store.json');
  assert.equal(fs.existsSync(storePath), true);

  resetDemoDataToDefault();
});

test('compra R$ 400 ativa escritório de forma idempotente preservando dados da demo e painel Admin só vê metadados', () => {
  resetDemoDataToDefault();

  const reg = startOfficeRegistration({
    officeName: 'Escritório Conversão Demo',
    lawyerName: 'Dr. Paulo Souza',
    oab: 'OAB/RJ 88.210',
    email: 'paulo@conversao.ficticio.br',
    ownerDocument: '99887766554',
    password: 'senhaConversao2026',
    intendedFlow: 'demo',
  });
  const done = completeOfficeRegistrationWithTotp(
    reg.registrationId!,
    currentTotp(reg.totpSecret!)
  );
  const demoOffice = done.office!;

  // Cria 1 atendimento na demo
  const demoCase: LegalCase = {
    id: 'caso-demo-conversao',
    officeId: demoOffice.id,
    clientName: 'Maria Helena (Fictício)',
    clientPhone: '(21) 99999-1234',
    clientEmail: 'maria@ficticio.br',
    clientDocumentMasked: '***.999.000-**',
    consent: {
      granted: true,
      grantedAt: new Date().toISOString(),
      channel: 'WhatsApp',
      purposeSummary: LGPD_TERM_CURRENT.purposeDefault,
      recordedBy: 'Dr. Paulo Souza',
      termVersion: LGPD_TERM_CURRENT.version,
      termDate: LGPD_TERM_CURRENT.date,
    },
    inputMode: 'texto',
    originalNarrative: 'Relato sigiloso que o admin nunca pode acessar.',
    audioFileName: null,
    transcriptText: null,
    intakeSheet: {
      area: 'Direito do Consumidor',
      urgencyLevel: 'normal',
      summary: 'Cobrança indevida relatada.',
      facts: [{ id: 'f-conv-1', description: 'Cliente relatou cobrança após cancelamento.', status: 'confirmado_relato' }],
      aiSuggestions: [],
      urgencyPoints: [],
      missingInfo: [],
      requiredDocuments: [],
      aiModelUsed: 'gemini-helium',
      generatedAt: new Date().toISOString(),
    },
    attachments: [],
    review: {
      reviewed: false,
      reviewedAt: null,
      reviewedBy: null,
      reviewerOab: null,
      notes: '',
      checklist: { factsChecked: false, uncertaintiesHandled: false, docsChecked: false },
    },
    status: 'aguardando_revisao',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    encryptionTag: 'AES-256-GCM',
  };
  saveCaseEncrypted(demoCase);
  assert.equal(countCasesByOffice(demoOffice.id), 1);

  // Registra cobrança Asaas pendente
  const order: PurchaseOrder = {
    id: 'ord-teste-400',
    officeId: demoOffice.id,
    officeName: demoOffice.name,
    ownerEmail: demoOffice.ownerEmail,
    asaasCustomerId: 'cus_teste_1',
    asaasPaymentId: 'pay_teste_400',
    checkoutUrl: 'https://sandbox.asaas.com/i/teste',
    pixQrCodeBase64: null,
    pixCopyPaste: null,
    amountCents: PRODUCT_PRICE_CENTS,
    status: 'pendente',
    createdAt: new Date().toISOString(),
    paidAt: null,
    receiptCode: null,
    processedEventIds: [],
    confirmationEmailSentAt: null,
  };
  savePurchaseOrder(order);

  // 1º webhook Asaas libera definitivamente
  const firstHit = activateOfficeFromOrderIdempotent({
    asaasPaymentId: 'pay_teste_400',
    eventId: 'evt_1',
  });
  assert.equal(firstHit.processed, true);
  assert.equal(firstHit.alreadyPaid, false);
  assert.equal(firstHit.office?.status, 'ativo');
  assert.equal(firstHit.order?.status, 'pago');
  assert.ok(firstHit.order?.receiptCode);
  assert.ok(firstHit.order?.confirmationEmailSentAt);

  // 2º webhook duplicado é idempotente
  const secondHit = activateOfficeFromOrderIdempotent({
    asaasPaymentId: 'pay_teste_400',
    eventId: 'evt_1',
  });
  assert.equal(secondHit.alreadyPaid, true);

  // Dados da demo permanecem preservados após conversão
  const preserved = getCasesByOffice(demoOffice.id);
  assert.equal(preserved.length, 1);
  assert.equal(preserved[0].id, 'caso-demo-conversao');

  // Visão Admin exibe metadados e receita, sem nenhum relato de cliente
  const overview = getAdminOverview();
  assert.equal(overview.metrics.totalRevenueCents, PRODUCT_PRICE_CENTS);
  const meta = overview.offices.find((o) => o.id === demoOffice.id);
  assert.ok(meta);
  assert.equal(meta.casesCount, 1);
  assert.equal('originalNarrative' in meta, false);

  // Bloqueio manual pelo Admin exige e registra justificativa
  adminSetOfficeStatus({
    adminEmail: 'comercial@avatix.com.br',
    officeId: demoOffice.id,
    status: 'bloqueado',
    reason: 'Solicitação de revisão cadastral',
  });
  assert.equal(getOfficeById(demoOffice.id)?.status, 'bloqueado');

  resetDemoDataToDefault();
});

test('isolamento estrito por escritório, equipe com TOTP e auditoria sem repetição', () => {
  resetDemoDataToDefault();
  const camilaCases = getCasesByOffice('office-camila-nogueira');
  assert.equal(getCaseByIdForOffice(camilaCases[0].id, 'office-silva-rocha'), null);
  assert.equal(deleteCaseForOffice(camilaCases[0].id, 'office-silva-rocha'), false);

  const added = addTeamMemberToOffice({
    officeId: 'office-silva-rocha',
    name: 'Dra. Ana Paula (Fictício)',
    oab: 'OAB/SP 999.300',
    email: 'anapaula@silvarocha.ficticio.br',
    role: 'Associado(a)',
    password: 'senhaEquipe123',
  });
  assert.ok(added.member && added.totpSecret && added.otpauthUri);

  // Auditoria deduplica eventos idênticos em sequência curta
  const beforeLen = getAccessLogsByOffice('office-silva-rocha').length;
  appendAccessLog({
    officeId: 'office-silva-rocha',
    userId: 'lawyer-beatriz',
    userName: 'Dra. Beatriz Silva',
    action: 'Abriu o relato original para conferência',
    targetType: 'case',
    targetId: 'caso-ficticio-101',
    targetLabel: 'Marcos Vinícius',
  });
  appendAccessLog({
    officeId: 'office-silva-rocha',
    userId: 'lawyer-beatriz',
    userName: 'Dra. Beatriz Silva',
    action: 'Abriu o relato original para conferência',
    targetType: 'case',
    targetId: 'caso-ficticio-101',
    targetLabel: 'Marcos Vinícius',
  });
  assert.equal(getAccessLogsByOffice('office-silva-rocha').length, beforeLen + 1);

  // Verifica confirmação de reset de senha (sem expor código fora do servidor)
  assert.equal(confirmPasswordReset('inexistente@exemplo.br', '123456', 'novaSenha123'), false);

  resetDemoDataToDefault();
});

test('gerador Pix EMV produz payload válido com CRC16 e matriz QR 25x25', () => {
  const payload = buildPixPayload({
    pixKey: '00.000.000/0001-99',
    beneficiaryName: 'SILVA ROCHA ADVOGADOS',
    city: 'Campinas',
    amountCents: 185000,
    txId: 'PROP102FICTICIO',
  });

  assert.ok(payload.startsWith('000201'));
  assert.ok(payload.includes('br.gov.bcb.pix'));
  assert.ok(payload.includes('54071850.00'));
  assert.match(payload, /6304[0-9A-F]{4}$/);

  const matrix = buildQrMatrix(payload);
  assert.equal(matrix.length, 25);
  assert.equal(matrix[0].length, 25);
});
