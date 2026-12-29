import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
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
  getDeadlineForOffice,
  getDeadlinesByOffice,
  getLatestOrderByOffice,
  getLawyerById,
  getMembersByOffice,
  getOfficeById,
  getPendingOrderByOffice,
  getProposalForOffice,
  getProposalsByOffice,
  getSessionByToken,
  markOrderFailedFromWebhook,
  needsAdminBootstrap,
  requestPasswordReset,
  resetDemoDataToDefault,
  revokeSession,
  saveCaseEncrypted,
  saveDeadline,
  saveProposal,
  savePurchaseOrder,
  startOfficeRegistration,
  updateTeamMemberInOffice,
  verifyTwoFactorChallenge,
  type SessionRecord,
} from './src/server/store.ts';
import { createAsaasSinglePaymentCheckout, isAsaasConfigured, verifyAsaasWebhookToken } from './src/server/asaas.ts';
import { structureClientNarrative, transcribeClientAudio } from './src/server/gemini.ts';
import {
  LGPD_TERM_CURRENT,
  PRODUCT_PRICE_CENTS,
  type CaseAttachment,
  type ConfirmedDeadline,
  type FeeProposal,
  type LegalCase,
  type PurchaseOrder,
} from './src/types.ts';
import { buildPixPayload } from './src/utils/pix.ts';

interface AuthenticatedRequest extends Request {
  authSession?: SessionRecord;
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sessão não autenticada. Faça login.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const session = getSessionByToken(token);
  if (!session || !session.twoFactorVerified) {
    res.status(401).json({ error: 'Sessão expirada. Entre novamente.' });
    return;
  }
  if (!session.isAdmin) {
    const office = getOfficeById(session.officeId);
    if (!office || office.status === 'bloqueado') {
      res.status(403).json({
        error: `Acesso bloqueado: ${office?.statusReason || 'entre em contato com comercial@avatix.com.br'}.`,
      });
      return;
    }
  }
  req.authSession = session;
  next();
}

function requireOfficeUser(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (req.authSession?.isAdmin) {
      res.status(403).json({
        error: 'Contas administrativas não têm acesso a relatos ou atendimentos dos escritórios.',
      });
      return;
    }
    next();
  });
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (!req.authSession?.isAdmin) {
      res.status(403).json({ error: 'Acesso restrito ao administrador do SaaS.' });
      return;
    }
    next();
  });
}

function getLawyerAndOffice(session: SessionRecord) {
  const lawyer = getLawyerById(session.userId)!;
  const office = getOfficeById(session.officeId)!;
  return { lawyer, office };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));

  // ---------- Admin First-Run Bootstrap Status ----------
  app.get('/api/auth/admin-bootstrap-status', (_req, res) => {
    res.json({
      needsBootstrap: needsAdminBootstrap(),
    });
  });

  app.post('/api/auth/admin-bootstrap', (req, res) => {
    const { password } = req.body ?? {};
    if (typeof password !== 'string' || password.length < 8) {
      res.status(400).json({ error: 'Defina uma senha administrativa com pelo menos 8 caracteres.' });
      return;
    }
    const result = claimAdminBootstrap(password);
    if (!result) {
      res.status(409).json({ error: 'A senha administrativa já foi configurada.' });
      return;
    }
    res.json(result);
  });

  // ---------- Free Demo / Purchase Registration with Real TOTP Setup ----------
  app.post('/api/auth/register-start', (req, res) => {
    const { officeName, lawyerName, oab, email, ownerDocument, password, intendedFlow } =
      req.body ?? {};
    if (
      typeof officeName !== 'string' ||
      !officeName.trim() ||
      typeof lawyerName !== 'string' ||
      !lawyerName.trim() ||
      typeof email !== 'string' ||
      !email.trim() ||
      typeof password !== 'string' ||
      password.length < 6
    ) {
      res.status(400).json({
        error: 'Preencha nome do escritório, seu nome, e-mail e senha (mínimo 6 caracteres).',
      });
      return;
    }

    const resStart = startOfficeRegistration({
      officeName,
      lawyerName,
      oab: typeof oab === 'string' ? oab : '',
      email,
      ownerDocument: typeof ownerDocument === 'string' ? ownerDocument : '',
      password,
      intendedFlow: intendedFlow === 'purchase' ? 'purchase' : 'demo',
    });

    if (resStart.error) {
      res.status(400).json({ error: resStart.error });
      return;
    }

    res.json(resStart);
  });

  app.post('/api/auth/register-verify-totp', (req, res) => {
    const { registrationId, code } = req.body ?? {};
    if (typeof registrationId !== 'string' || typeof code !== 'string') {
      res.status(400).json({ error: 'Informe o código de 6 dígitos do seu aplicativo autenticador.' });
      return;
    }

    const done = completeOfficeRegistrationWithTotp(registrationId, code);
    if (done.error || !done.session || !done.lawyer || !done.office) {
      res.status(400).json({ error: done.error || 'Falha ao confirmar código 2FA.' });
      return;
    }

    res.status(201).json({
      token: done.session.token,
      user: done.lawyer,
      office: done.office,
      isDemoMode: true,
      isAdmin: false,
      intendedFlow: done.intendedFlow,
      officeMembers: getMembersByOffice(done.office.id),
    });
  });

  // ---------- Standard Product Login (No exposed demo codes!) ----------
  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      res.status(400).json({ error: 'Informe e-mail e senha.' });
      return;
    }

    const result = authenticateByEmailAndPassword(email, password);
    if (result.error || !result.challengeId || !result.lawyer) {
      res.status(401).json({ error: result.error || 'E-mail ou senha inválidos.' });
      return;
    }

    res.json({
      challengeId: result.challengeId,
      lawyerName: result.lawyer.name,
      officeName: result.isAdmin ? 'Administração SaaS (AVATIX)' : result.office?.name,
      isAdmin: Boolean(result.isAdmin),
    });
  });

  app.post('/api/auth/verify-2fa', (req, res) => {
    const { challengeId, code } = req.body ?? {};
    if (typeof challengeId !== 'string' || typeof code !== 'string') {
      res.status(400).json({ error: 'Informe o código de 6 dígitos do aplicativo autenticador.' });
      return;
    }

    const result = verifyTwoFactorChallenge(challengeId, code);
    if (result.error || !result.session || !result.lawyer) {
      res.status(401).json({ error: result.error || 'Código 2FA inválido.' });
      return;
    }

    if (!result.session.isAdmin && result.office) {
      appendAccessLog({
        officeId: result.office.id,
        userId: result.lawyer.id,
        userName: result.lawyer.name,
        action: 'Entrou no sistema com verificação 2FA',
        targetType: 'auth',
        targetId: result.office.id,
        targetLabel: result.office.name,
      });
    }

    res.json({
      token: result.session.token,
      user: result.lawyer,
      office: result.office ?? null,
      isDemoMode: result.session.isDemoMode,
      isAdmin: result.session.isAdmin,
      officeMembers: result.session.isAdmin ? [] : getMembersByOffice(result.session.officeId),
    });
  });

  // Direct Sandbox Demo Entry (NO 2FA code displayed anywhere)
  app.post('/api/auth/demo-entry', (_req, res) => {
    const demo = createDirectDemoSession();
    if (!demo) {
      res.status(500).json({ error: 'Ambiente de demonstração indisponível.' });
      return;
    }
    res.json({
      token: demo.session.token,
      user: demo.lawyer,
      office: demo.office,
      isDemoMode: true,
      isAdmin: false,
      officeMembers: getMembersByOffice(demo.office.id),
    });
  });

  app.post('/api/auth/forgot-password', (req, res) => {
    const { email } = req.body ?? {};
    if (typeof email !== 'string' || !email.trim()) {
      res.status(400).json({ error: 'Informe o e-mail cadastrado.' });
      return;
    }
    requestPasswordReset(email);
    res.json({
      ok: true,
      message:
        'Se o e-mail estiver cadastrado, o código de redefinição foi enviado para o canal de recuperação do servidor.',
    });
  });

  app.post('/api/auth/reset-password', (req, res) => {
    const { email, code, newPassword } = req.body ?? {};
    if (
      typeof email !== 'string' ||
      typeof code !== 'string' ||
      typeof newPassword !== 'string' ||
      newPassword.length < 6
    ) {
      res.status(400).json({ error: 'Informe e-mail, código válido e nova senha (mín. 6 caracteres).' });
      return;
    }
    const ok = confirmPasswordReset(email, code, newPassword);
    if (!ok) {
      res.status(400).json({ error: 'Código de recuperação inválido ou expirado.' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
    const session = req.authSession!;
    if (!session.isAdmin) {
      const { lawyer, office } = getLawyerAndOffice(session);
      appendAccessLog({
        officeId: office.id,
        userId: lawyer.id,
        userName: lawyer.name,
        action: 'Encerrou a sessão de acesso',
        targetType: 'auth',
        targetId: office.id,
        targetLabel: office.name,
      });
    }
    revokeSession(session.token);
    res.json({ ok: true });
  });

  // ---------- Office Workspace ----------
  app.get('/api/workspace', requireOfficeUser, (req: AuthenticatedRequest, res) => {
    const session = req.authSession!;
    const { lawyer, office } = getLawyerAndOffice(session);
    res.json({
      office,
      user: lawyer,
      isDemoMode: office.status === 'demo',
      officeMembers: getMembersByOffice(office.id),
      cases: getCasesByOffice(office.id),
      deadlines: getDeadlinesByOffice(office.id),
      proposals: getProposalsByOffice(office.id),
      accessLogs: getAccessLogsByOffice(office.id),
      latestOrder: getLatestOrderByOffice(office.id),
      asaasConfigured: isAsaasConfigured(),
    });
  });

  app.post('/api/demo/reset', requireOfficeUser, (req: AuthenticatedRequest, res) => {
    const session = req.authSession!;
    if (!session.isDemoMode) {
      res.status(403).json({ error: 'Disponível apenas no ambiente de demonstração.' });
      return;
    }
    resetDemoDataToDefault();
    const demo = createDirectDemoSession();
    if (!demo) {
      res.status(500).json({ error: 'Falha ao restaurar demonstração.' });
      return;
    }
    res.json({
      token: demo.session.token,
      office: demo.office,
      user: demo.lawyer,
      officeMembers: getMembersByOffice(demo.office.id),
      cases: getCasesByOffice(demo.office.id),
      deadlines: getDeadlinesByOffice(demo.office.id),
      proposals: getProposalsByOffice(demo.office.id),
      accessLogs: getAccessLogsByOffice(demo.office.id),
    });
  });

  // ---------- Asaas R$ 400 Single-Payment Checkout & Idempotent Webhook ----------
  app.post('/api/billing/checkout', requireOfficeUser, async (req: AuthenticatedRequest, res) => {
    const session = req.authSession!;
    const { lawyer, office } = getLawyerAndOffice(session);

    if (office.status === 'ativo') {
      res.status(400).json({ error: 'Este escritório já possui licença definitiva ativa.' });
      return;
    }

    const { ownerCpfCnpj } = req.body ?? {};
    const doc =
      typeof ownerCpfCnpj === 'string' && ownerCpfCnpj.trim()
        ? ownerCpfCnpj.trim()
        : office.ownerDocument;

    if (!doc) {
      res.status(400).json({ error: 'Informe o CPF ou CNPJ do titular/escritório para emissão no Asaas.' });
      return;
    }

    // Prevent duplicate charges if a pending order already exists
    const existingPending = getPendingOrderByOffice(office.id);
    if (existingPending) {
      res.json({ order: existingPending, reused: true });
      return;
    }

    try {
      const orderId = `ord-${crypto.randomUUID().slice(0, 8)}`;
      const asaasResult = await createAsaasSinglePaymentCheckout({
        officeId: office.id,
        officeName: office.name,
        ownerEmail: office.ownerEmail,
        ownerCpfCnpj: doc,
        amountCents: PRODUCT_PRICE_CENTS,
        externalReference: orderId,
      });

      const order: PurchaseOrder = {
        id: orderId,
        officeId: office.id,
        officeName: office.name,
        ownerEmail: office.ownerEmail,
        asaasCustomerId: asaasResult.customerId,
        asaasPaymentId: asaasResult.paymentId,
        checkoutUrl: asaasResult.checkoutUrl,
        pixQrCodeBase64: asaasResult.pixQrCodeBase64,
        pixCopyPaste: asaasResult.pixCopyPaste,
        amountCents: PRODUCT_PRICE_CENTS,
        status: 'pendente',
        createdAt: new Date().toISOString(),
        paidAt: null,
        receiptCode: null,
        processedEventIds: [],
        confirmationEmailSentAt: null,
      };
      savePurchaseOrder(order);

      office.ownerDocument = doc;
      office.paymentStatus = 'pendente';

      appendAccessLog({
        officeId: office.id,
        userId: lawyer.id,
        userName: lawyer.name,
        action: 'Iniciou checkout de licença definitiva (R$ 400,00) no Asaas',
        targetType: 'billing',
        targetId: order.id,
        targetLabel: office.name,
      });

      res.status(201).json({ order });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Não foi possível gerar cobrança no Asaas.';
      res.status(503).json({ error: message });
    }
  });

  app.get('/api/billing/status', requireOfficeUser, (req: AuthenticatedRequest, res) => {
    const { office } = getLawyerAndOffice(req.authSession!);
    res.json({
      office,
      order: getLatestOrderByOffice(office.id),
      asaasConfigured: isAsaasConfigured(),
    });
  });

  // Asaas Webhook (authenticated via asaas-access-token, strictly idempotent)
  app.post('/api/webhooks/asaas', (req, res) => {
    const tokenHeader = req.headers['asaas-access-token'];
    const receivedToken = Array.isArray(tokenHeader) ? tokenHeader[0] : tokenHeader;

    if (!verifyAsaasWebhookToken(receivedToken)) {
      res.status(401).json({ error: 'Webhook token inválido.' });
      return;
    }

    const { id: eventId, event, payment } = req.body ?? {};
    const paymentId = payment?.id;
    if (typeof event !== 'string' || typeof paymentId !== 'string') {
      res.status(400).json({ error: 'Payload de webhook Asaas inválido.' });
      return;
    }

    const safeEventId = typeof eventId === 'string' && eventId ? eventId : `${event}:${paymentId}`;

    if (event === 'PAYMENT_CONFIRMED' || event === 'PAYMENT_RECEIVED') {
      const result = activateOfficeFromOrderIdempotent({
        asaasPaymentId: paymentId,
        eventId: safeEventId,
      });
      res.json({
        ok: true,
        idempotent: result.alreadyPaid,
        activated: Boolean(result.office && result.office.status === 'ativo'),
      });
      return;
    }

    if (
      event === 'PAYMENT_OVERDUE' ||
      event === 'PAYMENT_DELETED' ||
      event === 'PAYMENT_REFUNDED'
    ) {
      markOrderFailedFromWebhook({
        asaasPaymentId: paymentId,
        eventId: safeEventId,
        eventName: event,
      });
      res.json({ ok: true, status: 'falhou' });
      return;
    }

    res.json({ ok: true, ignored: event });
  });

  // ---------- Admin Panel Routes (Metadata ONLY — ZERO client narratives) ----------
  app.get('/api/admin/overview', requireAdmin, (_req, res) => {
    res.json(getAdminOverview());
  });

  app.post('/api/admin/offices/:id/status', requireAdmin, (req: AuthenticatedRequest, res) => {
    const { status, reason } = req.body ?? {};
    if (status !== 'ativo' && status !== 'bloqueado' && status !== 'demo') {
      res.status(400).json({ error: 'Status inválido.' });
      return;
    }
    if (typeof reason !== 'string' || reason.trim().length < 5) {
      res.status(400).json({
        error: 'Informe uma justificativa clara (mínimo 5 caracteres) para registrar no log.',
      });
      return;
    }

    const admin = getLawyerById(req.authSession!.userId)!;
    const result = adminSetOfficeStatus({
      adminEmail: admin.email,
      officeId: req.params.id,
      status,
      reason,
    });

    if (result.error) {
      res.status(404).json({ error: result.error });
      return;
    }

    res.json(getAdminOverview());
  });

  // ---------- Office Team & Permissions ----------
  app.post('/api/team/members', requireOfficeUser, (req: AuthenticatedRequest, res) => {
    const session = req.authSession!;
    const { lawyer, office } = getLawyerAndOffice(session);
    if (lawyer.role !== 'Titular') {
      res.status(403).json({ error: 'Apenas sócios titulares podem gerenciar usuários.' });
      return;
    }

    const { name, oab, email, role, password } = req.body ?? {};
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      typeof email !== 'string' ||
      !email.trim() ||
      typeof password !== 'string' ||
      password.length < 6
    ) {
      res.status(400).json({ error: 'Informe nome, e-mail e senha inicial (mín. 6 caracteres).' });
      return;
    }

    const result = addTeamMemberToOffice({
      officeId: office.id,
      name,
      oab: typeof oab === 'string' ? oab : '',
      email,
      role: role === 'Titular' ? 'Titular' : 'Associado(a)',
      password,
    });

    if (result.error || !result.member) {
      res.status(400).json({ error: result.error || 'Não foi possível adicionar o usuário.' });
      return;
    }

    appendAccessLog({
      officeId: office.id,
      userId: lawyer.id,
      userName: lawyer.name,
      action: `Adicionou usuário à equipe (${result.member.role})`,
      targetType: 'team',
      targetId: result.member.id,
      targetLabel: result.member.name,
    });

    res.status(201).json({
      member: result.member,
      otpauthUri: result.otpauthUri,
      totpSecret: result.totpSecret,
      officeMembers: getMembersByOffice(office.id),
    });
  });

  app.patch('/api/team/members/:id', requireOfficeUser, (req: AuthenticatedRequest, res) => {
    const session = req.authSession!;
    const { lawyer, office } = getLawyerAndOffice(session);
    if (lawyer.role !== 'Titular') {
      res.status(403).json({ error: 'Apenas sócios titulares podem alterar permissões.' });
      return;
    }
    if (req.params.id === lawyer.id && req.body?.active === false) {
      res.status(400).json({ error: 'Você não pode desativar o próprio acesso.' });
      return;
    }

    const updated = updateTeamMemberInOffice({
      officeId: office.id,
      memberId: req.params.id,
      role: req.body?.role,
      active: req.body?.active,
    });

    if (!updated) {
      res.status(404).json({ error: 'Usuário não encontrado neste escritório.' });
      return;
    }

    appendAccessLog({
      officeId: office.id,
      userId: lawyer.id,
      userName: lawyer.name,
      action: `Atualizou permissão de ${updated.name} (${updated.role} · ${updated.active ? 'Ativo' : 'Inativo'})`,
      targetType: 'team',
      targetId: updated.id,
      targetLabel: updated.name,
    });

    res.json({
      member: updated,
      officeMembers: getMembersByOffice(office.id),
    });
  });

  // ---------- Intake & AI (Facts strictly from narrative; AI suggestions separated) ----------
  app.post('/api/intake/transcribe', requireOfficeUser, async (req: AuthenticatedRequest, res) => {
    const { base64Audio, mimeType } = req.body ?? {};
    if (typeof base64Audio !== 'string' || !base64Audio.trim()) {
      res.status(400).json({ error: 'Envie os dados de áudio em base64.' });
      return;
    }
    const safeMime =
      typeof mimeType === 'string' && mimeType.startsWith('audio/')
        ? mimeType.split(';')[0]
        : 'audio/webm';

    try {
      const result = await transcribeClientAudio({
        base64Audio,
        mimeType: safeMime,
      });
      res.json(result);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Falha ao transcrever o áudio do cliente.';
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/cases', requireOfficeUser, async (req: AuthenticatedRequest, res) => {
    const session = req.authSession!;
    const { lawyer, office } = getLawyerAndOffice(session);

    // Enforce free demo limit (1 full case) without losing existing data
    if (office.status === 'demo' && office.demoCaseLimit > 0) {
      const currentCount = countCasesByOffice(office.id);
      if (currentCount >= office.demoCaseLimit) {
        res.status(403).json({
          code: 'DEMO_LIMIT_REACHED',
          error:
            'Você atingiu o limite de 1 atendimento completo da demonstração gratuita. Libere a licença definitiva (R$ 400, pagamento único) mantendo seus dados salvos.',
        });
        return;
      }
    }

    const {
      clientName,
      clientPhone,
      clientEmail,
      clientDocumentMasked,
      consentGranted,
      consentChannel,
      consentPurpose,
      inputMode,
      narrativeText,
      audioFileName,
      transcriptText,
    } = req.body ?? {};

    if (!consentGranted) {
      res.status(400).json({
        error: 'O registro de consentimento LGPD do cliente é obrigatório antes da triagem.',
      });
      return;
    }
    if (typeof clientName !== 'string' || !clientName.trim()) {
      res.status(400).json({ error: 'Informe o nome do cliente.' });
      return;
    }
    if (typeof narrativeText !== 'string' || narrativeText.trim().length < 15) {
      res.status(400).json({
        error: 'O relato precisa ter ao menos 15 caracteres para organizar a ficha.',
      });
      return;
    }

    let extracted;
    try {
      extracted = await structureClientNarrative(narrativeText.trim());
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Erro ao processar relato com IA. Tente novamente.';
      res.status(502).json({ error: message });
      return;
    }

    const now = new Date().toISOString();
    const caseId = `caso-${crypto.randomUUID().slice(0, 8)}`;

    const newCase: LegalCase = {
      id: caseId,
      officeId: office.id,
      clientName: clientName.trim(),
      clientPhone: typeof clientPhone === 'string' ? clientPhone.trim() : '',
      clientEmail: typeof clientEmail === 'string' ? clientEmail.trim() : '',
      clientDocumentMasked:
        typeof clientDocumentMasked === 'string' && clientDocumentMasked.trim()
          ? clientDocumentMasked.trim()
          : 'Não informado',
      consent: {
        granted: true,
        grantedAt: now,
        channel:
          consentChannel === 'Presencial' ||
          consentChannel === 'WhatsApp' ||
          consentChannel === 'Formulário Web' ||
          consentChannel === 'Telefone'
            ? consentChannel
            : 'WhatsApp',
        purposeSummary:
          typeof consentPurpose === 'string' && consentPurpose.trim()
            ? consentPurpose.trim()
            : LGPD_TERM_CURRENT.purposeDefault,
        recordedBy: lawyer.name,
        termVersion: LGPD_TERM_CURRENT.version,
        termDate: LGPD_TERM_CURRENT.date,
      },
      inputMode: inputMode === 'audio' ? 'audio' : 'texto',
      originalNarrative: narrativeText.trim(),
      audioFileName: typeof audioFileName === 'string' ? audioFileName : null,
      transcriptText:
        inputMode === 'audio'
          ? typeof transcriptText === 'string'
            ? transcriptText
            : narrativeText.trim()
          : null,
      intakeSheet: {
        area: extracted.area,
        urgencyLevel: extracted.urgencyLevel,
        summary: extracted.summary,
        facts: extracted.facts.map((f, idx) => ({
          id: `f-${caseId}-${idx}`,
          description: f.description,
          status: f.status,
        })),
        aiSuggestions: extracted.aiSuggestions.map((s, idx) => ({
          id: `s-${caseId}-${idx}`,
          text: s.text,
          category: s.category,
        })),
        urgencyPoints: extracted.urgencyPoints,
        missingInfo: extracted.missingInfo.map((label, idx) => ({
          id: `m-${caseId}-${idx}`,
          label,
          status: 'a_confirmar',
        })),
        requiredDocuments: extracted.requiredDocuments.map((doc, idx) => ({
          id: `d-${caseId}-${idx}`,
          name: doc.fromNarrative ? doc.name : `${doc.name} (sugestão a confirmar)`,
          received: false,
          fromNarrative: doc.fromNarrative,
        })),
        aiModelUsed: extracted.modelUsed,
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

    saveCaseEncrypted(newCase);
    appendAccessLog({
      officeId: office.id,
      userId: lawyer.id,
      userName: lawyer.name,
      action: `Cadastrou atendimento e registrou consentimento LGPD (${LGPD_TERM_CURRENT.version})`,
      targetType: 'case',
      targetId: newCase.id,
      targetLabel: newCase.clientName,
    });

    res.status(201).json({ caseItem: newCase });
  });

  app.post('/api/cases/:id/audit-view', requireOfficeUser, (req: AuthenticatedRequest, res) => {
    const { lawyer, office } = getLawyerAndOffice(req.authSession!);
    const existing = getCaseByIdForOffice(req.params.id, office.id);
    if (!existing) {
      res.status(404).json({ error: 'Atendimento não encontrado neste escritório.' });
      return;
    }

    appendAccessLog({
      officeId: office.id,
      userId: lawyer.id,
      userName: lawyer.name,
      action: 'Abriu o relato original para conferência',
      targetType: 'case',
      targetId: existing.id,
      targetLabel: existing.clientName,
    });

    res.json({ ok: true });
  });

  app.patch('/api/cases/:id/sheet', requireOfficeUser, (req: AuthenticatedRequest, res) => {
    const { lawyer, office } = getLawyerAndOffice(req.authSession!);
    const existing = getCaseByIdForOffice(req.params.id, office.id);
    if (!existing) {
      res.status(404).json({ error: 'Atendimento não encontrado neste escritório.' });
      return;
    }

    const { intakeSheet, reviewNotes } = req.body ?? {};
    if (!intakeSheet || typeof intakeSheet !== 'object') {
      res.status(400).json({ error: 'Dados da ficha inválidos.' });
      return;
    }

    const updated: LegalCase = {
      ...existing,
      intakeSheet: {
        ...existing.intakeSheet,
        area: intakeSheet.area ?? existing.intakeSheet.area,
        urgencyLevel: intakeSheet.urgencyLevel ?? existing.intakeSheet.urgencyLevel,
        summary:
          typeof intakeSheet.summary === 'string'
            ? intakeSheet.summary
            : existing.intakeSheet.summary,
        facts: Array.isArray(intakeSheet.facts) ? intakeSheet.facts : existing.intakeSheet.facts,
        aiSuggestions: Array.isArray(intakeSheet.aiSuggestions)
          ? intakeSheet.aiSuggestions
          : existing.intakeSheet.aiSuggestions,
        urgencyPoints: Array.isArray(intakeSheet.urgencyPoints)
          ? intakeSheet.urgencyPoints
          : existing.intakeSheet.urgencyPoints,
        missingInfo: Array.isArray(intakeSheet.missingInfo)
          ? intakeSheet.missingInfo
          : existing.intakeSheet.missingInfo,
        requiredDocuments: Array.isArray(intakeSheet.requiredDocuments)
          ? intakeSheet.requiredDocuments
          : existing.intakeSheet.requiredDocuments,
      },
      review: {
        ...existing.review,
        notes: typeof reviewNotes === 'string' ? reviewNotes : existing.review.notes,
      },
      updatedAt: new Date().toISOString(),
    };

    saveCaseEncrypted(updated);
    appendAccessLog({
      officeId: office.id,
      userId: lawyer.id,
      userName: lawyer.name,
      action: 'Editou a ficha de triagem',
      targetType: 'case',
      targetId: updated.id,
      targetLabel: updated.clientName,
    });

    res.json({ caseItem: updated });
  });

  app.post('/api/cases/:id/attachments', requireOfficeUser, (req: AuthenticatedRequest, res) => {
    const { lawyer, office } = getLawyerAndOffice(req.authSession!);
    const existing = getCaseByIdForOffice(req.params.id, office.id);
    if (!existing) {
      res.status(404).json({ error: 'Atendimento não encontrado neste escritório.' });
      return;
    }

    const { fileName, mimeType, sizeBytes, dataBase64 } = req.body ?? {};
    if (
      typeof fileName !== 'string' ||
      !fileName.trim() ||
      typeof dataBase64 !== 'string' ||
      !dataBase64
    ) {
      res.status(400).json({ error: 'Arquivo inválido.' });
      return;
    }
    if (Number(sizeBytes) > 4 * 1024 * 1024) {
      res.status(400).json({ error: 'O anexo deve ter no máximo 4 MB.' });
      return;
    }

    const attachment: CaseAttachment = {
      id: `anexo-${crypto.randomUUID().slice(0, 8)}`,
      fileName: fileName.trim(),
      mimeType: typeof mimeType === 'string' ? mimeType : 'application/octet-stream',
      sizeBytes: Number(sizeBytes) || 0,
      uploadedAt: new Date().toISOString(),
      uploadedBy: lawyer.name,
      dataBase64,
    };

    const updated: LegalCase = {
      ...existing,
      attachments: [...(existing.attachments ?? []), attachment],
      updatedAt: new Date().toISOString(),
    };

    saveCaseEncrypted(updated);
    appendAccessLog({
      officeId: office.id,
      userId: lawyer.id,
      userName: lawyer.name,
      action: `Anexou documento do cliente (${attachment.fileName})`,
      targetType: 'case',
      targetId: updated.id,
      targetLabel: updated.clientName,
    });

    res.status(201).json({ caseItem: updated });
  });

  app.delete('/api/cases/:id/attachments/:attId', requireOfficeUser, (req: AuthenticatedRequest, res) => {
    const { lawyer, office } = getLawyerAndOffice(req.authSession!);
    const existing = getCaseByIdForOffice(req.params.id, office.id);
    if (!existing) {
      res.status(404).json({ error: 'Atendimento não encontrado neste escritório.' });
      return;
    }
    const target = (existing.attachments ?? []).find((a) => a.id === req.params.attId);
    if (!target) {
      res.status(404).json({ error: 'Anexo não encontrado.' });
      return;
    }

    const updated: LegalCase = {
      ...existing,
      attachments: (existing.attachments ?? []).filter((a) => a.id !== req.params.attId),
      updatedAt: new Date().toISOString(),
    };
    saveCaseEncrypted(updated);

    appendAccessLog({
      officeId: office.id,
      userId: lawyer.id,
      userName: lawyer.name,
      action: `Removeu anexo (${target.fileName})`,
      targetType: 'case',
      targetId: updated.id,
      targetLabel: updated.clientName,
    });

    res.json({ caseItem: updated });
  });

  app.post('/api/cases/:id/confirm-review', requireOfficeUser, (req: AuthenticatedRequest, res) => {
    const { lawyer, office } = getLawyerAndOffice(req.authSession!);
    const existing = getCaseByIdForOffice(req.params.id, office.id);
    if (!existing) {
      res.status(404).json({ error: 'Atendimento não encontrado neste escritório.' });
      return;
    }

    const { notes, checklist } = req.body ?? {};
    if (
      !checklist ||
      !checklist.factsChecked ||
      !checklist.uncertaintiesHandled ||
      !checklist.docsChecked
    ) {
      res.status(400).json({
        error: 'Complete os 3 itens do checklist de revisão antes de confirmar a ficha.',
      });
      return;
    }

    const now = new Date().toISOString();

    const updated: LegalCase = {
      ...existing,
      review: {
        reviewed: true,
        reviewedAt: now,
        reviewedBy: lawyer.name,
        reviewerOab: lawyer.oab,
        notes: typeof notes === 'string' ? notes : existing.review.notes,
        checklist: {
          factsChecked: true,
          uncertaintiesHandled: true,
          docsChecked: true,
        },
      },
      status: existing.status === 'aguardando_revisao' ? 'revisado' : existing.status,
      updatedAt: now,
    };

    saveCaseEncrypted(updated);
    appendAccessLog({
      officeId: office.id,
      userId: lawyer.id,
      userName: lawyer.name,
      action: `Confirmou revisão obrigatória da ficha (${lawyer.oab})`,
      targetType: 'case',
      targetId: updated.id,
      targetLabel: updated.clientName,
    });

    res.json({ caseItem: updated });
  });

  app.post('/api/deadlines', requireOfficeUser, (req: AuthenticatedRequest, res) => {
    const { lawyer, office } = getLawyerAndOffice(req.authSession!);
    const { caseId, title, dueDate, deadlineType, assignedToId, emailNotify, sourceNote } =
      req.body ?? {};

    if (typeof caseId !== 'string' || typeof title !== 'string' || typeof dueDate !== 'string') {
      res.status(400).json({ error: 'Informe atendimento, descrição e data do prazo.' });
      return;
    }

    const caseItem = getCaseByIdForOffice(caseId, office.id);
    if (!caseItem) {
      res.status(404).json({ error: 'Atendimento não encontrado neste escritório.' });
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
      res.status(400).json({ error: 'Selecione uma data válida para o prazo.' });
      return;
    }

    const officeMembers = getMembersByOffice(office.id);
    const assignee = officeMembers.find((m) => m.id === assignedToId) ?? lawyer;

    const dl: ConfirmedDeadline = {
      id: `prazo-${crypto.randomUUID().slice(0, 8)}`,
      caseId: caseItem.id,
      officeId: office.id,
      title: title.trim(),
      dueDate,
      deadlineType: deadlineType === 'processual' ? 'processual' : 'interno',
      assignedToId: assignee.id,
      assignedToName: assignee.name,
      emailNotify: emailNotify !== false,
      sourceNote:
        typeof sourceNote === 'string' && sourceNote.trim()
          ? sourceNote.trim()
          : 'Informado e conferido manualmente pelo advogado',
      confirmedBy: lawyer.name,
      confirmedAt: new Date().toISOString(),
      completed: false,
      alertsAck: {
        days7: false,
        days3: false,
        days1: false,
      },
    };

    saveDeadline(dl);
    appendAccessLog({
      officeId: office.id,
      userId: lawyer.id,
      userName: lawyer.name,
      action: `Registrou prazo ${dl.deadlineType} (${dueDate}) atribuído a ${dl.assignedToName}`,
      targetType: 'deadline',
      targetId: dl.id,
      targetLabel: dl.title,
    });

    res.status(201).json({ deadline: dl });
  });

  app.patch('/api/deadlines/:id', requireOfficeUser, (req: AuthenticatedRequest, res) => {
    const { lawyer, office } = getLawyerAndOffice(req.authSession!);
    const existing = getDeadlineForOffice(req.params.id, office.id);
    if (!existing) {
      res.status(404).json({ error: 'Prazo não encontrado neste escritório.' });
      return;
    }

    const { completed, alertsAck } = req.body ?? {};
    const updated: ConfirmedDeadline = {
      ...existing,
      completed: typeof completed === 'boolean' ? completed : existing.completed,
      alertsAck:
        alertsAck && typeof alertsAck === 'object'
          ? {
              days7: Boolean(alertsAck.days7),
              days3: Boolean(alertsAck.days3),
              days1: Boolean(alertsAck.days1),
            }
          : existing.alertsAck,
    };

    saveDeadline(updated);
    appendAccessLog({
      officeId: office.id,
      userId: lawyer.id,
      userName: lawyer.name,
      action:
        typeof completed === 'boolean'
          ? updated.completed
            ? 'Marcou prazo como cumprido'
            : 'Reabriu prazo'
          : 'Registrou ciência de alerta de prazo',
      targetType: 'deadline',
      targetId: updated.id,
      targetLabel: updated.title,
    });

    res.json({ deadline: updated });
  });

  app.post('/api/proposals', requireOfficeUser, (req: AuthenticatedRequest, res) => {
    const { lawyer, office } = getLawyerAndOffice(req.authSession!);
    const { caseId, amountCents, paymentTerms, scopeSummary, validUntil } = req.body ?? {};

    if (typeof caseId !== 'string') {
      res.status(400).json({ error: 'Atendimento obrigatório.' });
      return;
    }
    const caseItem = getCaseByIdForOffice(caseId, office.id);
    if (!caseItem) {
      res.status(404).json({ error: 'Atendimento não encontrado neste escritório.' });
      return;
    }
    if (!caseItem.review.reviewed) {
      res.status(403).json({
        error:
          'Revisão obrigatória pendente: confirme a revisão na aba da ficha antes de gerar proposta de honorários.',
      });
      return;
    }

    const parsedAmount = Number(amountCents);
    if (!Number.isFinite(parsedAmount) || parsedAmount < 1000) {
      res.status(400).json({ error: 'Informe um valor válido de honorários (mínimo R$ 10,00).' });
      return;
    }
    if (typeof paymentTerms !== 'string' || !paymentTerms.trim()) {
      res.status(400).json({ error: 'Informe as condições de pagamento.' });
      return;
    }
    if (typeof scopeSummary !== 'string' || !scopeSummary.trim()) {
      res.status(400).json({ error: 'Descreva o escopo dos serviços da proposta.' });
      return;
    }
    if (typeof validUntil !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(validUntil)) {
      res.status(400).json({ error: 'Informe a data de validade da proposta.' });
      return;
    }

    const id = `prop-${crypto.randomUUID().slice(0, 8)}`;
    const pixPayload = buildPixPayload({
      pixKey: office.pixKey,
      beneficiaryName: office.pixBeneficiary,
      city: office.city,
      amountCents: Math.round(parsedAmount),
      txId: id.toUpperCase().replace(/[^A-Z0-9]/g, ''),
    });

    const proposal: FeeProposal = {
      id,
      caseId: caseItem.id,
      officeId: office.id,
      amountCents: Math.round(parsedAmount),
      paymentTerms: paymentTerms.trim(),
      scopeSummary: scopeSummary.trim(),
      validUntil,
      pixPayload,
      status: 'enviada',
      createdAt: new Date().toISOString(),
      paidAt: null,
      paymentNote: null,
      registeredBy: null,
    };

    saveProposal(proposal);

    const updatedCase: LegalCase = {
      ...caseItem,
      status: caseItem.status === 'pago' ? 'pago' : 'proposta_enviada',
      updatedAt: new Date().toISOString(),
    };
    saveCaseEncrypted(updatedCase);

    appendAccessLog({
      officeId: office.id,
      userId: lawyer.id,
      userName: lawyer.name,
      action: `Gerou proposta e cobrança Pix (${(proposal.amountCents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })})`,
      targetType: 'fee',
      targetId: proposal.id,
      targetLabel: caseItem.clientName,
    });

    res.status(201).json({ proposal, caseItem: updatedCase });
  });

  app.post('/api/proposals/:id/mark-paid', requireOfficeUser, (req: AuthenticatedRequest, res) => {
    const { lawyer, office } = getLawyerAndOffice(req.authSession!);
    const existing = getProposalForOffice(req.params.id, office.id);
    if (!existing) {
      res.status(404).json({ error: 'Proposta não encontrada neste escritório.' });
      return;
    }

    const { paymentNote } = req.body ?? {};
    if (typeof paymentNote !== 'string' || paymentNote.trim().length < 5) {
      res.status(400).json({
        error:
          'Informe a observação ou número/referência do comprovante antes de registrar a baixa manual.',
      });
      return;
    }

    const now = new Date().toISOString();

    const updatedProp: FeeProposal = {
      ...existing,
      status: 'paga',
      paidAt: now,
      paymentNote: paymentNote.trim(),
      registeredBy: lawyer.name,
    };
    saveProposal(updatedProp);

    const relatedCase = getCaseByIdForOffice(existing.caseId, office.id);
    let updatedCase: LegalCase | null = null;
    if (relatedCase) {
      updatedCase = {
        ...relatedCase,
        status: 'pago',
        updatedAt: now,
      };
      saveCaseEncrypted(updatedCase);
    }

    appendAccessLog({
      officeId: office.id,
      userId: lawyer.id,
      userName: lawyer.name,
      action: `Registrou baixa manual do pagamento Pix (${updatedProp.paymentNote})`,
      targetType: 'fee',
      targetId: updatedProp.id,
      targetLabel: relatedCase?.clientName ?? updatedProp.id,
    });

    res.json({ proposal: updatedProp, caseItem: updatedCase });
  });

  app.get('/api/cases/:id/export', requireOfficeUser, (req: AuthenticatedRequest, res) => {
    const { lawyer, office } = getLawyerAndOffice(req.authSession!);
    const existing = getCaseByIdForOffice(req.params.id, office.id);
    if (!existing) {
      res.status(404).json({ error: 'Atendimento não encontrado neste escritório.' });
      return;
    }

    const caseDeadlines = getDeadlinesByOffice(office.id).filter((d) => d.caseId === existing.id);
    const caseProposals = getProposalsByOffice(office.id).filter((p) => p.caseId === existing.id);

    appendAccessLog({
      officeId: office.id,
      userId: lawyer.id,
      userName: lawyer.name,
      action: 'Exportou dados completos do cliente (LGPD JSON)',
      targetType: 'lgpd',
      targetId: existing.id,
      targetLabel: existing.clientName,
    });

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="lgpd-${existing.id}.json"`);
    res.send(
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          officeName: office.name,
          caseData: existing,
          confirmedDeadlines: caseDeadlines,
          feeProposals: caseProposals,
        },
        null,
        2
      )
    );
  });

  app.delete('/api/cases/:id', requireOfficeUser, (req: AuthenticatedRequest, res) => {
    const { lawyer, office } = getLawyerAndOffice(req.authSession!);
    if (lawyer.role !== 'Titular') {
      res.status(403).json({
        error: 'Apenas sócios titulares podem excluir definitivamente os dados de um cliente.',
      });
      return;
    }

    const existing = getCaseByIdForOffice(req.params.id, office.id);
    if (!existing) {
      res.status(404).json({ error: 'Atendimento não encontrado neste escritório.' });
      return;
    }

    const deleted = deleteCaseForOffice(existing.id, office.id);
    if (!deleted) {
      res.status(404).json({ error: 'Falha ao excluir atendimento.' });
      return;
    }

    appendAccessLog({
      officeId: office.id,
      userId: lawyer.id,
      userName: lawyer.name,
      action: 'Excluiu definitivamente os dados do cliente (LGPD)',
      targetType: 'lgpd',
      targetId: existing.id,
      targetLabel: existing.clientName,
    });

    res.json({ ok: true, deletedId: existing.id });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`JusTriagem server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
