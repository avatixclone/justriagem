import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ADMIN_EMAIL,
  activateOfficeFromOrderIdempotent,
  addTeamMemberToOffice,
  adminSetOfficeStatus,
  appendAccessLog,
  authenticateByEmailAndPasswordDirect,
  authenticateWithGoogle,
  buildOfficeUsageSummary,
  COLLECTIONS,
  confirmPasswordReset,
  consumeOfficeAudioSeconds,
  countCasesByOffice,
  createDirectDemoSession,
  deleteCaseForOffice,
  exportEncryptedBackupSnapshot,
  exportOfficeBackupAndConsumeQuota,
  getAccessLogsByOffice,
  getAdminOverview,
  getCaseByIdForOffice,
  getCasesByOffice,
  getConsentRecordsByOffice,
  getDeadlinesByOffice,
  getOfficeById,
  getSessionByToken,
  listBackupSnapshots,
  registerOfficeDirect,
  revokeSession,
  saveCaseEncrypted,
  saveDeadline,
  savePurchaseOrder,
  setStoreAdapter,
  type StoredLegalCaseDoc,
} from '../src/server/store.ts';
import { createInMemoryDbAdapter } from '../src/server/storeAdapter.ts';
import {
  ADDON_PACKAGES,
  BASE_MONTHLY_AUDIO_MINUTES,
  BASE_MONTHLY_BACKUPS,
  LGPD_TERM_CURRENT,
  MAINTENANCE_EXTRA_AUDIO_MINUTES,
  MAINTENANCE_EXTRA_BACKUPS,
  PRODUCT_PRICE_CENTS,
  type ConfirmedDeadline,
  type LegalCase,
  type PurchaseOrder,
} from '../src/types.ts';
import { buildPixPayload, buildQrMatrix } from '../src/utils/pix.ts';

function makeCase(params: { id: string; officeId: string; clientName: string; narrative: string }): LegalCase {
  const now = new Date().toISOString();
  return {
    id: params.id,
    officeId: params.officeId,
    clientName: params.clientName,
    clientPhone: '(19) 99999-0000',
    clientEmail: 'cliente@exemplo.ficticio.br',
    clientDocumentMasked: '***.111.222-**',
    consent: {
      granted: true,
      grantedAt: now,
      channel: 'WhatsApp',
      purposeSummary: LGPD_TERM_CURRENT.purposeDefault,
      recordedBy: 'Dra. Teste',
      termVersion: LGPD_TERM_CURRENT.version,
      termDate: LGPD_TERM_CURRENT.date,
    },
    inputMode: 'texto',
    originalNarrative: params.narrative,
    audioFileName: null,
    transcriptText: params.narrative,
    intakeSheet: {
      area: 'Direito Cível',
      urgencyLevel: 'normal',
      summary: 'Resumo fictício para teste automatizado.',
      facts: [{ id: `f-${params.id}`, description: 'Fato literal do relato.', status: 'confirmado_relato' }],
      aiSuggestions: [
        {
          id: `s-${params.id}`,
          text: 'Solicitar comprovante adicional (sugestão a confirmar)',
          category: 'prova_sugerida',
        },
      ],
      urgencyPoints: [],
      missingInfo: [{ id: `m-${params.id}`, label: 'Data exata (a confirmar)', status: 'a_confirmar' }],
      requiredDocuments: [],
      aiModelUsed: 'gemini-helium',
      generatedAt: now,
    },
    attachments: [],
    review: {
      reviewed: false,
      reviewedAt: null,
      reviewedBy: null,
      reviewerOab: null,
      notes: '',
      checklist: {
        factsChecked: false,
        uncertaintiesHandled: false,
        docsChecked: false,
      },
    },
    status: 'aguardando_revisao',
    createdAt: now,
    updatedAt: now,
    encryptionTag: 'AES-256-GCM',
  };
}

test('Google Sign-In sem 2FA: nova conta cria demo (1 atendimento), Admin entra no painel e e-mail não verificado é recusado', async () => {
  const adapter = createInMemoryDbAdapter();
  setStoreAdapter(adapter);

  // Recusa conta Google sem e-mail verificado
  const unverified = await authenticateWithGoogle({
    email: 'novo@escritorio.com.br',
    name: 'Dr. Sem Verificação',
    uid: 'uid-unverified',
    emailVerified: false,
  });
  assert.ok(unverified.error);

  // Nova conta Google cria escritório demo com limite de 1 atendimento e sem 2FA
  const newGoogle = await authenticateWithGoogle({
    email: 'dra.marina@adv.com.br',
    name: 'Dra. Marina Costa',
    uid: 'uid-marina-1',
    emailVerified: true,
    intendedFlow: 'demo',
  });
  assert.ok(newGoogle.session && newGoogle.office && newGoogle.lawyer);
  assert.equal(newGoogle.isNewAccount, true);
  assert.equal(newGoogle.office.status, 'demo');
  assert.equal(newGoogle.office.demoCaseLimit, 1);
  assert.equal(newGoogle.lawyer.twoFactorEnabled, false);
  assert.equal(newGoogle.lawyer.authProvider, 'google');

  // Sessão persistente recuperada pelo token (armazenada com hash)
  const fetchedSession = await getSessionByToken(newGoogle.session.token);
  assert.ok(fetchedSession);
  assert.equal(fetchedSession.officeId, newGoogle.office.id);
  const rawSessions = await adapter.queryDocs<Record<string, unknown>>(COLLECTIONS.sessions);
  assert.equal(rawSessions.length, 1);
  assert.equal('token' in rawSessions[0], false); // raw token nunca é salvo no banco!

  // Admin comercial@avatix.com.br entra com Google direto no painel Admin
  const adminLogin = await authenticateWithGoogle({
    email: ADMIN_EMAIL,
    name: 'Elizandro AVATIX',
    uid: 'uid-admin-avatix',
    emailVerified: true,
  });
  assert.ok(adminLogin.session && adminLogin.lawyer);
  assert.equal(adminLogin.session.isAdmin, true);
  assert.equal(adminLogin.office, null);
});

test('persistência Firestore, limite de 1 caso na demo e upgrade Asaas R$ 400 idempotente preservam dados', async () => {
  const adapter = createInMemoryDbAdapter();
  setStoreAdapter(adapter);

  const created = await authenticateWithGoogle({
    email: 'paulo@conversao.com.br',
    name: 'Dr. Paulo Souza',
    uid: 'uid-paulo',
    emailVerified: true,
  });
  const demoOffice = created.office!;

  const narrative = 'Relato confidencial do cliente que deve permanecer criptografado em repouso.';
  const demoCase = makeCase({
    id: 'caso-demo-1',
    officeId: demoOffice.id,
    clientName: 'Maria Helena (Fictício)',
    narrative,
  });
  await saveCaseEncrypted(demoCase, true);

  // Verifica que o relato foi cifrado com AES-256-GCM no banco e consentRecord foi gravado
  const rawCase = await adapter.getDoc<StoredLegalCaseDoc>(COLLECTIONS.cases, demoCase.id);
  assert.ok(rawCase);
  assert.equal('originalNarrative' in rawCase, false);
  assert.ok(rawCase.encryptedNarrative.cipherText && rawCase.encryptedNarrative.iv && rawCase.encryptedNarrative.tag);
  const consents = await getConsentRecordsByOffice(demoOffice.id);
  assert.equal(consents.length, 1);
  assert.equal(consents[0].termVersion, LGPD_TERM_CURRENT.version);

  // Limite de 1 caso na demo é contabilizado corretamente
  assert.equal(await countCasesByOffice(demoOffice.id), 1);

  // Registra prazo e confirma persistência após logout/novo login Google
  const dl: ConfirmedDeadline = {
    id: 'prazo-demo-1',
    caseId: demoCase.id,
    officeId: demoOffice.id,
    title: 'Conferir documentos',
    dueDate: '2027-02-10',
    deadlineType: 'interno',
    assignedToId: created.lawyer!.id,
    assignedToName: created.lawyer!.name,
    emailNotify: true,
    sourceNote: 'Conferido manualmente',
    confirmedBy: created.lawyer!.name,
    confirmedAt: new Date().toISOString(),
    completed: false,
    alertsAck: { days7: false, days3: false, days1: false },
  };
  await saveDeadline(dl);

  await revokeSession(created.session!.token);
  assert.equal(await getSessionByToken(created.session!.token), null);

  // Gera pedido Asaas pendente e processa webhook 2x (idempotência)
  const order: PurchaseOrder = {
    id: 'ord-400-test',
    officeId: demoOffice.id,
    officeName: demoOffice.name,
    ownerEmail: demoOffice.ownerEmail,
    asaasCustomerId: 'cus_1',
    asaasPaymentId: 'pay_400_test',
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
  await savePurchaseOrder(order);

  const firstWebhook = await activateOfficeFromOrderIdempotent({
    asaasPaymentId: 'pay_400_test',
    eventId: 'evt_paid_1',
  });
  assert.equal(firstWebhook.processed, true);
  assert.equal(firstWebhook.alreadyPaid, false);
  assert.equal(firstWebhook.office?.status, 'ativo');
  assert.ok(firstWebhook.order?.receiptCode);

  const duplicateWebhook = await activateOfficeFromOrderIdempotent({
    asaasPaymentId: 'pay_400_test',
    eventId: 'evt_paid_1',
  });
  assert.equal(duplicateWebhook.alreadyPaid, true);

  // Returning paid account entra com status ativo e dados preservados
  const returningLogin = await authenticateWithGoogle({
    email: 'paulo@conversao.com.br',
    name: 'Dr. Paulo Souza',
    uid: 'uid-paulo',
    emailVerified: true,
  });
  assert.equal(returningLogin.isNewAccount, false);
  assert.equal(returningLogin.office?.status, 'ativo');
  assert.equal(returningLogin.session?.isDemoMode, false);

  const preservedCases = await getCasesByOffice(demoOffice.id);
  assert.equal(preservedCases.length, 1);
  assert.equal(preservedCases[0].originalNarrative, narrative);
  assert.equal((await getDeadlinesByOffice(demoOffice.id)).length, 1);

  // Admin vê metadados e receita, nunca o relato
  const overview = await getAdminOverview();
  assert.equal(overview.metrics.totalRevenueCents, PRODUCT_PRICE_CENTS);
  assert.equal(overview.metrics.convertedFromDemo, 1);
  const meta = overview.offices.find((o) => o.id === demoOffice.id)!;
  assert.equal(meta.casesCount, 1);
  assert.equal('originalNarrative' in meta, false);

  // Backup exportado mantém relatos criptografados e registra metadados em backups
  const bkp = await exportEncryptedBackupSnapshot(ADMIN_EMAIL);
  const exportedCases = (bkp.snapshot.collections as { cases: StoredLegalCaseDoc[] }).cases;
  assert.equal(exportedCases.length, 1);
  assert.equal('originalNarrative' in exportedCases[0], false);
  assert.ok(exportedCases[0].encryptedNarrative.cipherText);
  assert.equal((await listBackupSnapshots()).length, 1);
});

test('isolamento por escritório, cadastro direto por e-mail sem 2FA, exclusão LGPD preserva logs e bloqueio revoga sessões', async () => {
  const adapter = createInMemoryDbAdapter();
  setStoreAdapter(adapter);

  const demo = await createDirectDemoSession();
  assert.equal(demo.office.id, 'office-silva-rocha');

  const officeB = await registerOfficeDirect({
    officeName: 'Escritório B Isolado',
    lawyerName: 'Dra. Camila Nogueira',
    oab: 'OAB/MG 998.412',
    email: 'camila@escritoriob.com.br',
    ownerDocument: '12345678909',
    password: 'senhaSegura2026',
    intendedFlow: 'demo',
  });
  assert.ok(officeB.session && officeB.office && officeB.lawyer);

  const loginB = await authenticateByEmailAndPasswordDirect(
    'camila@escritoriob.com.br',
    'senhaSegura2026'
  );
  assert.ok(loginB.session);

  const caseB = makeCase({
    id: 'caso-isolado-b',
    officeId: officeB.office.id,
    clientName: 'Cliente B',
    narrative: 'Narrativa exclusiva do escritório B.',
  });
  await saveCaseEncrypted(caseB, true);

  // Escritório A não acessa nem exclui dados do escritório B
  assert.equal(await getCaseByIdForOffice(caseB.id, demo.office.id), null);
  assert.equal(await deleteCaseForOffice(caseB.id, demo.office.id), false);

  // Adiciona membro sem TOTP
  const added = await addTeamMemberToOffice({
    officeId: officeB.office.id,
    name: 'Dr. João Mendes',
    oab: 'OAB/MG 123.000',
    email: 'joao@escritoriob.com.br',
    role: 'Associado(a)',
    password: 'senhaEquipe123',
  });
  assert.ok(added.member);
  assert.equal(added.member.twoFactorEnabled, false);

  // Exclusão LGPD apaga caso mas preserva trilha de auditoria
  await appendAccessLog({
    officeId: officeB.office.id,
    userId: officeB.lawyer.id,
    userName: officeB.lawyer.name,
    action: 'Excluiu caso para teste LGPD',
    targetType: 'lgpd',
    targetId: caseB.id,
    targetLabel: caseB.clientName,
  });
  const logsBefore = await getAccessLogsByOffice(officeB.office.id);
  assert.equal(await deleteCaseForOffice(caseB.id, officeB.office.id), true);
  assert.equal((await getCasesByOffice(officeB.office.id)).length, 0);
  assert.equal((await getAccessLogsByOffice(officeB.office.id)).length, logsBefore.length);

  // Bloqueio administrativo revoga sessões ativas do escritório
  await adminSetOfficeStatus({
    adminEmail: ADMIN_EMAIL,
    officeId: officeB.office.id,
    status: 'bloqueado',
    reason: 'Bloqueio preventivo para verificação cadastral',
  });
  assert.equal((await getOfficeById(officeB.office.id))?.status, 'bloqueado');
  assert.equal(await getSessionByToken(loginB.session.token), null);

  // Reset de senha inexistente falha silenciosamente
  assert.equal(await confirmPasswordReset('inexistente@exemplo.br', '123456', 'novaSenha123'), false);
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

test('franquia mensal (30 min áudio / 2 backups), rollover preservando saldo extra, isolamento no backup e webhooks idempotentes de pacotes', async () => {
  const adapter = createInMemoryDbAdapter();
  setStoreAdapter(adapter);

  const officeA = await authenticateWithGoogle({
    email: 'a@quota.com.br',
    name: 'Dra. Alice Quota',
    uid: 'uid-alice',
    emailVerified: true,
  });
  const officeB = await authenticateWithGoogle({
    email: 'b@quota.com.br',
    name: 'Dr. Bruno Isolado',
    uid: 'uid-bruno',
    emailVerified: true,
  });

  // Ativa escritório A com licença R$ 400 (legado sem orderType deve funcionar!)
  const licenseOrder: PurchaseOrder = {
    id: 'ord-lic-a',
    officeId: officeA.office!.id,
    officeName: officeA.office!.name,
    ownerEmail: officeA.office!.ownerEmail,
    asaasCustomerId: 'cus_a',
    asaasPaymentId: 'pay_lic_a',
    checkoutUrl: null,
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
  await savePurchaseOrder(licenseOrder);
  const licActivated = await activateOfficeFromOrderIdempotent({
    asaasPaymentId: 'pay_lic_a',
    eventId: 'evt_lic_a',
  });
  assert.equal(licActivated.office?.status, 'ativo');

  // Cria casos em A e B para validar isolamento no backup por escritório
  await saveCaseEncrypted(
    makeCase({ id: 'case-a1', officeId: officeA.office!.id, clientName: 'Cliente A', narrative: 'Relato exclusivo A' }),
    true
  );
  await saveCaseEncrypted(
    makeCase({ id: 'case-b1', officeId: officeB.office!.id, clientName: 'Cliente B', narrative: 'Relato exclusivo B' }),
    true
  );

  // Consome toda a franquia mensal de 30 min em A
  const decDate = new Date('2026-12-15T15:00:00.000Z');
  const usageStart = buildOfficeUsageSummary(licActivated.office!, decDate);
  assert.equal(usageStart.audioIncludedSeconds, BASE_MONTHLY_AUDIO_MINUTES * 60);
  assert.equal(usageStart.backupsLimit, BASE_MONTHLY_BACKUPS);

  const c1 = await consumeOfficeAudioSeconds(officeA.office!.id, 1800, decDate);
  assert.equal(c1.summary.audioMonthlyRemainingSeconds, 0);
  assert.equal(c1.summary.audioTotalRemainingSeconds, 0);

  // Compra pacote extra +60 min (idempotente — webhook disparado 2x não duplica saldo!)
  const packOrder: PurchaseOrder = {
    id: 'ord-pack-60',
    officeId: officeA.office!.id,
    officeName: officeA.office!.name,
    ownerEmail: officeA.office!.ownerEmail,
    asaasCustomerId: 'cus_a',
    asaasPaymentId: 'pay_pack_60',
    checkoutUrl: null,
    pixQrCodeBase64: null,
    pixCopyPaste: null,
    amountCents: ADDON_PACKAGES.audio_pack_60.amountCents,
    status: 'pendente',
    createdAt: new Date().toISOString(),
    paidAt: null,
    receiptCode: null,
    processedEventIds: [],
    confirmationEmailSentAt: null,
    orderType: 'audio_pack_60',
    description: ADDON_PACKAGES.audio_pack_60.description,
    creditAudioSeconds: 3600,
  };
  await savePurchaseOrder(packOrder);
  const p1 = await activateOfficeFromOrderIdempotent({
    asaasPaymentId: 'pay_pack_60',
    eventId: 'evt_pack_1',
  });
  const p2 = await activateOfficeFromOrderIdempotent({
    asaasPaymentId: 'pay_pack_60',
    eventId: 'evt_pack_1',
  });
  assert.equal(p1.alreadyPaid, false);
  assert.equal(p2.alreadyPaid, true);
  assert.equal(p1.office?.extraAudioSecondsBalance, 3600);
  assert.equal(p1.office?.receiptCode, licActivated.office?.receiptCode); // não sobrescreve recibo da licença!

  // Consome 600s do saldo extra em dezembro (fica com 3000s)
  const c2 = await consumeOfficeAudioSeconds(officeA.office!.id, 600, decDate);
  assert.equal(c2.deductedFromExtra, 600);
  assert.equal(c2.summary.audioExtraBalanceSeconds, 3000);

  // Virada de mês (janeiro/2027) zera consumo mensal mas PRESERVA saldo extra avulso!
  const janDate = new Date('2027-01-05T15:00:00.000Z');
  const janSummary = buildOfficeUsageSummary((await getOfficeById(officeA.office!.id))!, janDate);
  assert.equal(janSummary.audioMonthlyUsedSeconds, 0);
  assert.equal(janSummary.audioMonthlyRemainingSeconds, BASE_MONTHLY_AUDIO_MINUTES * 60);
  assert.equal(janSummary.audioExtraBalanceSeconds, 3000);

  // Backup do escritório A: máximo 2/mês e NUNCA inclui dados de B
  const bkp1 = await exportOfficeBackupAndConsumeQuota(officeA.office!.id, officeA.lawyer!, decDate);
  assert.ok(bkp1.snapshot);
  const bkpCases = (bkp1.snapshot!.data as { cases: LegalCase[] }).cases;
  assert.equal(bkpCases.length, 1);
  assert.equal(bkpCases[0].id, 'case-a1');
  assert.equal(bkp1.summary?.backupsRemaining, 1);

  const bkp2 = await exportOfficeBackupAndConsumeQuota(officeA.office!.id, officeA.lawyer!, decDate);
  assert.ok(bkp2.snapshot);
  assert.equal(bkp2.summary?.backupsRemaining, 0);

  const bkp3Blocked = await exportOfficeBackupAndConsumeQuota(officeA.office!.id, officeA.lawyer!, decDate);
  assert.equal(bkp3Blocked.code, 'BACKUP_LIMIT_REACHED');

  // Contrata Manutenção & Expansão Trimestral (R$ 50 / 90 dias -> +120 min/mês e +4 backups/mês)
  const qOrder: PurchaseOrder = {
    id: 'ord-q-plan',
    officeId: officeA.office!.id,
    officeName: officeA.office!.name,
    ownerEmail: officeA.office!.ownerEmail,
    asaasCustomerId: 'cus_a',
    asaasPaymentId: 'pay_q_plan',
    checkoutUrl: null,
    pixQrCodeBase64: null,
    pixCopyPaste: null,
    amountCents: ADDON_PACKAGES.quarterly_plan.amountCents,
    status: 'pendente',
    createdAt: new Date().toISOString(),
    paidAt: null,
    receiptCode: null,
    processedEventIds: [],
    confirmationEmailSentAt: null,
    orderType: 'quarterly_plan',
    description: ADDON_PACKAGES.quarterly_plan.description,
  };
  await savePurchaseOrder(qOrder);
  const qRes = await activateOfficeFromOrderIdempotent({
    asaasPaymentId: 'pay_q_plan',
    eventId: 'evt_q_1',
  });
  assert.ok(qRes.office?.maintenanceExpiresAt);
  const qUsage = buildOfficeUsageSummary(qRes.office!);
  assert.equal(qUsage.maintenanceActive, true);
  assert.equal(
    qUsage.audioIncludedSeconds,
    (BASE_MONTHLY_AUDIO_MINUTES + MAINTENANCE_EXTRA_AUDIO_MINUTES) * 60
  );
  assert.equal(qUsage.backupsLimit, BASE_MONTHLY_BACKUPS + MAINTENANCE_EXTRA_BACKUPS);

  // Admin receita soma licença + pacote extra + trimestral
  const overview = await getAdminOverview();
  assert.equal(
    overview.metrics.totalRevenueCents,
    PRODUCT_PRICE_CENTS +
      ADDON_PACKAGES.audio_pack_60.amountCents +
      ADDON_PACKAGES.quarterly_plan.amountCents
  );
});
