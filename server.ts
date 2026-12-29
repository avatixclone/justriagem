import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  activateOfficeFromOrderIdempotent,
  addTeamMemberToOffice,
  adminSetOfficeStatus,
  appendAccessLog,
  applySubscriptionEventOrdered,
  applyVerifiedPaymentEventIdempotent,
  authenticateByEmailAndPasswordDirect,
  authenticateWithGoogle,
  buildExternalReference,
  buildOfficeUsageSummary,
  buildSanitizedWebhookPayload,
  confirmPasswordReset,
  consumeOfficeAudioSeconds,
  countCasesByOffice,
  createDirectDemoSession,
  deleteCaseForOffice,
  exportEncryptedBackupSnapshot,
  exportOfficeBackupAndConsumeQuota,
  findAvatixPayConfigByWebhookToken,
  findOrderByExternalReferenceOrPaymentId,
  getAccessLogsByOffice,
  getAdminOverview,
  getAvatixPayAdminPublicView,
  getAvatixPayRuntimeConfig,
  getCaseByIdForOffice,
  getCasesByOffice,
  getConsentRecordsByOffice,
  getDeadlineForOffice,
  getDeadlinesByOffice,
  getLatestOrderByOffice,
  getLawyerById,
  getMembersByOffice,
  getOfficeById,
  getOrdersByOffice,
  getPendingOrderByOffice,
  getProposalForOffice,
  getProposalsByOffice,
  getSessionByToken,
  getWebhookEventByEventId,
  listBackupSnapshots,
  markOrderFailedFromWebhook,
  parseExternalReference,
  recordAvatixPayConnectionTestResult,
  recordAvatixPayWebhookTimestamp,
  registerOfficeDirect,
  requestPasswordReset,
  resetDemoDataToDefault,
  revokeSession,
  sanitizeIntegrationError,
  saveAvatixPayEnvConfig,
  saveCaseEncrypted,
  saveDeadline,
  saveProposal,
  savePurchaseOrder,
  saveWebhookEvent,
  updateOffice,
  updateTeamMemberInOffice,
  type SessionRecord,
} from './src/server/store.ts';
import {
  getFirestoreConfigSummary,
  isFirestorePermissionError,
  verifyFirebaseIdToken,
} from './src/server/firebaseAdmin.ts';
import {
  createAsaasPaymentWithConfig,
  createAsaasSinglePaymentCheckout,
  createAsaasSubscriptionWithConfig,
  fetchAsaasPaymentById,
  fetchAsaasSubscriptionById,
  isAsaasConfigured,
  testAsaasConnection,
  verifyAsaasWebhookToken,
} from './src/server/asaas.ts';
import { structureClientNarrative, transcribeClientAudio } from './src/server/gemini.ts';
import {
  ADDON_PACKAGES,
  LGPD_TERM_CURRENT,
  PRODUCT_PRICE_CENTS,
  type AsaasEnvironment,
  type CaseAttachment,
  type ConfirmedDeadline,
  type FeeProposal,
  type LegalCase,
  type OrderType,
  type PurchaseOrder,
} from './src/types.ts';
import { buildPixPayload } from './src/utils/pix.ts';

interface AuthenticatedRequest extends Request {
  authSession?: SessionRecord;
}

type AsyncHandler = (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => Promise<void> | void;

function wrapAsync(fn: AsyncHandler) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function sendFirestoreErrorIfApplicable(err: unknown, res: Response): boolean {
  if (isFirestorePermissionError(err)) {
    const cfg = getFirestoreConfigSummary();
    res.status(503).json({
      code: 'FIRESTORE_PERMISSION_DENIED',
      error:
        `Banco de dados Firestore temporariamente sem permissão de gravação/leitura no ambiente atual (${cfg.projectId} / ${cfg.region}). ` +
        'Conceda a permissão roles/datastore.user à conta de serviço do servidor e tente novamente.',
    });
    return true;
  }
  return false;
}

function verifyBackupCronSecret(headerValue: string | undefined): boolean {
  const expected = process.env.BACKUP_CRON_SECRET?.trim();
  if (!expected || !headerValue) return false;
  const a = Buffer.from(headerValue.trim());
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function resolveAvatixPayWebhookUrl(req: Request): string {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl) {
    const clean = envUrl.replace(/\/+$/, '');
    const isLocal = /^http:\/\/(localhost|127\.0\.0\.1)/i.test(clean);
    const httpsBase = isLocal ? clean : clean.replace(/^http:\/\//i, 'https://');
    return `${httpsBase}/api/webhooks/avatix-pay`;
  }
  const forwardedHost = req.headers['x-forwarded-host'];
  const hostHeader = Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost || req.headers.host;
  if (hostHeader && typeof hostHeader === 'string') {
    const cleanHost = hostHeader.split(',')[0].trim();
    const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(cleanHost);
    const proto = isLocal ? 'http' : 'https';
    return `${proto}://${cleanHost}/api/webhooks/avatix-pay`;
  }
  return 'https://justriagem.avatix.com.br/api/webhooks/avatix-pay';
}

function normalizeAsaasEnv(value: unknown): AsaasEnvironment | null {
  if (value === 'sandbox' || value === 'production') return value;
  return null;
}

function doesAsaasStatusMatchEvent(eventType: string, asaasStatus: string): boolean {
  const s = asaasStatus.toUpperCase();
  if (eventType === 'PAYMENT_CONFIRMED' || eventType === 'PAYMENT_RECEIVED' || eventType === 'PAYMENT_RECEIVED_IN_CASH') {
    return ['CONFIRMED', 'RECEIVED', 'RECEIVED_IN_CASH', 'DUNNING_RECEIVED'].includes(s);
  }
  if (eventType === 'PAYMENT_OVERDUE') {
    return s === 'OVERDUE' || ['CONFIRMED', 'RECEIVED', 'RECEIVED_IN_CASH'].includes(s);
  }
  if (eventType === 'PAYMENT_DELETED') {
    return true;
  }
  if (
    eventType === 'PAYMENT_REFUNDED' ||
    eventType === 'PAYMENT_PARTIALLY_REFUNDED' ||
    eventType === 'PAYMENT_RECEIVED_IN_CASH_UNDONE'
  ) {
    return s.includes('REFUND') || s === 'RECEIVED_IN_CASH_UNDONE';
  }
  if (
    eventType === 'PAYMENT_CHARGEBACK_REQUESTED' ||
    eventType === 'PAYMENT_CHARGEBACK_DISPUTE' ||
    eventType === 'PAYMENT_AWAITING_CHARGEBACK_REVERSAL'
  ) {
    return s.includes('CHARGEBACK');
  }
  if (eventType === 'PAYMENT_CHARGEBACK_REVERSAL') {
    return ['CONFIRMED', 'RECEIVED', 'RECEIVED_IN_CASH'].includes(s);
  }
  return true;
}

const requireAuth = wrapAsync(async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sessão não autenticada. Faça login.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const session = await getSessionByToken(token);
  if (!session) {
    res.status(401).json({ error: 'Sessão expirada. Entre novamente.' });
    return;
  }
  if (!session.isAdmin) {
    const office = await getOfficeById(session.officeId);
    if (!office || office.status === 'bloqueado') {
      res.status(403).json({
        error: `Acesso bloqueado: ${office?.statusReason || 'entre em contato com comercial@avatix.com.br'}.`,
      });
      return;
    }
  }
  req.authSession = session;
  next();
});

const requireOfficeUser = wrapAsync(async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  requireAuth(req, res, () => {
    if (req.authSession?.isAdmin) {
      res.status(403).json({
        error: 'Contas administrativas não têm acesso a relatos ou atendimentos dos escritórios.',
      });
      return;
    }
    next();
  });
});

const requireAdmin = wrapAsync(async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  requireAuth(req, res, () => {
    if (!req.authSession?.isAdmin) {
      res.status(403).json({ error: 'Acesso restrito ao administrador do SaaS.' });
      return;
    }
    next();
  });
});

async function getLawyerAndOffice(session: SessionRecord) {
  const [lawyer, office] = await Promise.all([
    getLawyerById(session.userId),
    getOfficeById(session.officeId),
  ]);
  if (!lawyer || !office) {
    throw new Error('Cadastro de usuário ou escritório não encontrado.');
  }
  return { lawyer, office };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));

  // ---------- Health / DB Metadata (non-sensitive) ----------
  app.get('/api/health', (_req, res) => {
    const cfg = getFirestoreConfigSummary();
    res.json({
      ok: true,
      storage: 'firestore',
      region: cfg.region,
      authMode: 'google-no-2fa',
    });
  });

  // ---------- Primary Authentication: Google Sign-In (NO 2FA) ----------
  app.post(
    '/api/auth/google',
    wrapAsync(async (req, res) => {
      const { idToken, intendedFlow } = req.body ?? {};
      if (typeof idToken !== 'string' || !idToken.trim()) {
        res.status(400).json({ error: 'Token Google ausente. Tente entrar novamente.' });
        return;
      }

      let decoded;
      try {
        decoded = await verifyFirebaseIdToken(idToken.trim());
      } catch (err) {
        const code = (err as { code?: string })?.code ?? '';
        const msg = err instanceof Error ? err.message : String(err);
        console.error('[Auth Google] verifyIdToken failed:', code, msg);
        res.status(401).json({
          error:
            code === 'auth/id-token-expired'
              ? 'Sessão do Google expirada. Clique em "Entrar com Google" novamente.'
              : 'Não foi possível validar o login com Google. Tente novamente.',
        });
        return;
      }

      if (!decoded.email) {
        res.status(400).json({ error: 'A conta Google não retornou um e-mail válido.' });
        return;
      }

      const result = await authenticateWithGoogle({
        email: decoded.email,
        name: typeof decoded.name === 'string' ? decoded.name : decoded.email.split('@')[0],
        uid: decoded.uid,
        emailVerified: Boolean(decoded.email_verified),
        intendedFlow: intendedFlow === 'purchase' ? 'purchase' : 'demo',
      });

      if (result.error || !result.session || !result.lawyer) {
        res.status(403).json({ error: result.error || 'Acesso negado.' });
        return;
      }

      const officeMembers = result.session.isAdmin
        ? []
        : await getMembersByOffice(result.session.officeId);

      res.status(result.isNewAccount ? 201 : 200).json({
        token: result.session.token,
        user: result.lawyer,
        office: result.office ?? null,
        isDemoMode: result.session.isDemoMode,
        isAdmin: result.session.isAdmin,
        isNewAccount: Boolean(result.isNewAccount),
        intendedFlow: result.intendedFlow,
        officeMembers,
      });
    })
  );

  // ---------- Secondary Email/Password Registration & Login (Direct, NO 2FA) ----------
  app.post(
    '/api/auth/register',
    wrapAsync(async (req, res) => {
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

      const done = await registerOfficeDirect({
        officeName,
        lawyerName,
        oab: typeof oab === 'string' ? oab : '',
        email,
        ownerDocument: typeof ownerDocument === 'string' ? ownerDocument : '',
        password,
        intendedFlow: intendedFlow === 'purchase' ? 'purchase' : 'demo',
      });

      if (done.error || !done.session || !done.lawyer || !done.office) {
        res.status(400).json({ error: done.error || 'Falha ao cadastrar escritório.' });
        return;
      }

      res.status(201).json({
        token: done.session.token,
        user: done.lawyer,
        office: done.office,
        isDemoMode: true,
        isAdmin: false,
        intendedFlow: done.intendedFlow,
        officeMembers: await getMembersByOffice(done.office.id),
      });
    })
  );

  app.post(
    '/api/auth/login',
    wrapAsync(async (req, res) => {
      const { email, password } = req.body ?? {};
      if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
        res.status(400).json({ error: 'Informe e-mail e senha.' });
        return;
      }

      const result = await authenticateByEmailAndPasswordDirect(email, password);
      if (result.error || !result.session || !result.lawyer) {
        res.status(401).json({ error: result.error || 'E-mail ou senha inválidos.' });
        return;
      }

      res.json({
        token: result.session.token,
        user: result.lawyer,
        office: result.office ?? null,
        isDemoMode: result.session.isDemoMode,
        isAdmin: result.session.isAdmin,
        officeMembers: result.session.isAdmin
          ? []
          : await getMembersByOffice(result.session.officeId),
      });
    })
  );

  // Direct Sandbox Demo Entry (NO 2FA, fictional data only)
  app.post(
    '/api/auth/demo-entry',
    wrapAsync(async (_req, res) => {
      const demo = await createDirectDemoSession();
      res.json({
        token: demo.session.token,
        user: demo.lawyer,
        office: demo.office,
        isDemoMode: true,
        isAdmin: false,
        officeMembers: await getMembersByOffice(demo.office.id),
      });
    })
  );

  app.post(
    '/api/auth/forgot-password',
    wrapAsync(async (req, res) => {
      const { email } = req.body ?? {};
      if (typeof email !== 'string' || !email.trim()) {
        res.status(400).json({ error: 'Informe o e-mail cadastrado.' });
        return;
      }
      await requestPasswordReset(email);
      res.json({
        ok: true,
        message:
          'Se o e-mail estiver cadastrado com senha, o código de redefinição foi enviado ao canal de recuperação do servidor.',
      });
    })
  );

  app.post(
    '/api/auth/reset-password',
    wrapAsync(async (req, res) => {
      const { email, code, newPassword } = req.body ?? {};
      if (
        typeof email !== 'string' ||
        typeof code !== 'string' ||
        typeof newPassword !== 'string' ||
        newPassword.length < 6
      ) {
        res
          .status(400)
          .json({ error: 'Informe e-mail, código válido e nova senha (mín. 6 caracteres).' });
        return;
      }
      const ok = await confirmPasswordReset(email, code, newPassword);
      if (!ok) {
        res.status(400).json({ error: 'Código de recuperação inválido ou expirado.' });
        return;
      }
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/auth/logout',
    requireAuth,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
      const session = req.authSession!;
      if (!session.isAdmin) {
        const { lawyer, office } = await getLawyerAndOffice(session);
        await appendAccessLog({
          officeId: office.id,
          userId: lawyer.id,
          userName: lawyer.name,
          action: 'Encerrou a sessão de acesso',
          targetType: 'auth',
          targetId: office.id,
          targetLabel: office.name,
        });
      }
      await revokeSession(session.token);
      res.json({ ok: true });
    })
  );

  // ---------- Office Workspace ----------
  app.get(
    '/api/workspace',
    requireOfficeUser,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
      const session = req.authSession!;
      const { lawyer, office } = await getLawyerAndOffice(session);
      const [officeMembers, cases, deadlines, proposals, accessLogs, consentRecords, orders] =
        await Promise.all([
          getMembersByOffice(office.id),
          getCasesByOffice(office.id),
          getDeadlinesByOffice(office.id),
          getProposalsByOffice(office.id),
          getAccessLogsByOffice(office.id),
          getConsentRecordsByOffice(office.id),
          getOrdersByOffice(office.id),
        ]);

      const avatixCfg = await getAvatixPayRuntimeConfig();

      res.json({
        office,
        user: lawyer,
        isDemoMode: office.status === 'demo',
        usage: buildOfficeUsageSummary(office),
        officeMembers,
        cases,
        deadlines,
        proposals,
        accessLogs,
        consentRecords,
        latestOrder: orders[0] ?? null,
        orders,
        asaasConfigured: Boolean(avatixCfg) || isAsaasConfigured(),
      });
    })
  );

  app.post(
    '/api/office/backup/export',
    requireOfficeUser,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
      const session = req.authSession!;
      const { lawyer, office } = await getLawyerAndOffice(session);

      const result = await exportOfficeBackupAndConsumeQuota(office.id, lawyer);
      if (result.error || !result.snapshot || !result.backupId) {
        const statusCode = result.code === 'BACKUP_LIMIT_REACHED' ? 403 : 400;
        res.status(statusCode).json({
          code: result.code,
          error: result.error || 'Não foi possível gerar o backup do escritório.',
          usage: result.summary,
        });
        return;
      }

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="justriagem-${result.backupId}.json"`);
      res.setHeader('X-Backup-Id', result.backupId);
      res.send(JSON.stringify(result.snapshot, null, 2));
    })
  );

  app.post(
    '/api/demo/reset',
    requireOfficeUser,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
      const session = req.authSession!;
      if (!session.isDemoMode || session.officeId !== 'office-silva-rocha') {
        res.status(403).json({
          error: 'A restauração de exemplos está disponível apenas na demonstração rápida.',
        });
        return;
      }
      await resetDemoDataToDefault();
      const demo = await createDirectDemoSession();
      const [officeMembers, cases, deadlines, proposals, accessLogs] = await Promise.all([
        getMembersByOffice(demo.office.id),
        getCasesByOffice(demo.office.id),
        getDeadlinesByOffice(demo.office.id),
        getProposalsByOffice(demo.office.id),
        getAccessLogsByOffice(demo.office.id),
      ]);
      res.json({
        token: demo.session.token,
        office: demo.office,
        user: demo.lawyer,
        officeMembers,
        cases,
        deadlines,
        proposals,
        accessLogs,
      });
    })
  );

  // ---------- Asaas Checkout (License + Audio Packs + Optional Quarterly Maintenance) & Idempotent Webhook ----------
  app.post(
    '/api/billing/checkout',
    requireOfficeUser,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
      const session = req.authSession!;
      const { lawyer, office } = await getLawyerAndOffice(session);

      const rawOrderType = req.body?.orderType;
      const validOrderTypes: OrderType[] = [
        'license',
        'audio_pack_60',
        'audio_pack_180',
        'quarterly_plan',
      ];
      const orderType: OrderType =
        typeof rawOrderType === 'string' && validOrderTypes.includes(rawOrderType as OrderType)
          ? (rawOrderType as OrderType)
          : 'license';

      if (orderType === 'license' && office.status === 'ativo') {
        res.status(400).json({ error: 'Este escritório já possui licença definitiva ativa.' });
        return;
      }

      if (orderType !== 'license' && office.status !== 'ativo') {
        res.status(403).json({
          error:
            'Adquira primeiro a licença definitiva (R$ 400, pagamento único) para contratar pacotes extras ou expansão trimestral.',
        });
        return;
      }

      const { ownerCpfCnpj } = req.body ?? {};
      const doc =
        typeof ownerCpfCnpj === 'string' && ownerCpfCnpj.trim()
          ? ownerCpfCnpj.trim()
          : office.ownerDocument;

      if (!doc) {
        res.status(400).json({
          error: 'Informe o CPF ou CNPJ do titular/escritório para emissão no Asaas.',
        });
        return;
      }

      const existingPending = await getPendingOrderByOffice(office.id, orderType);
      if (existingPending) {
        res.json({ order: existingPending, reused: true });
        return;
      }

      // Always derive price, description and audio credits on the server
      const addonDef = orderType === 'license' ? null : ADDON_PACKAGES[orderType];
      const amountCents = addonDef ? addonDef.amountCents : PRODUCT_PRICE_CENTS;
      const description = addonDef
        ? addonDef.description
        : 'JusTriagem — Licença definitiva (pagamento único, sem mensalidade)';
      const creditAudioSeconds = addonDef?.creditAudioMinutes
        ? addonDef.creditAudioMinutes * 60
        : 0;

      const avatixCfg = await getAvatixPayRuntimeConfig();
      const appCode = avatixCfg?.appCode || 'JUSTRIAGEM';
      let createdWithKey: string | null = null;

      try {
        const orderId = `ord-${crypto.randomUUID().slice(0, 8)}`;
        const externalReference = buildExternalReference(appCode, orderId);
        let asaasResult;
        let integrationSource: 'avatix_pay' | 'legacy' = 'legacy';
        let environment: AsaasEnvironment | undefined;

        if (avatixCfg) {
          createdWithKey = avatixCfg.apiKey;
          integrationSource = 'avatix_pay';
          environment = avatixCfg.environment;
          asaasResult = await createAsaasPaymentWithConfig({
            apiKey: avatixCfg.apiKey,
            environment: avatixCfg.environment,
            officeId: office.id,
            officeName: office.name,
            ownerEmail: office.ownerEmail,
            ownerCpfCnpj: doc,
            amountCents,
            externalReference,
            description,
          });
        } else {
          asaasResult = await createAsaasSinglePaymentCheckout({
            officeId: office.id,
            officeName: office.name,
            ownerEmail: office.ownerEmail,
            ownerCpfCnpj: doc,
            amountCents,
            externalReference,
            description,
          });
        }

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
          amountCents,
          status: 'pendente',
          createdAt: new Date().toISOString(),
          paidAt: null,
          receiptCode: null,
          processedEventIds: [],
          confirmationEmailSentAt: null,
          orderType,
          description,
          creditAudioSeconds: creditAudioSeconds > 0 ? creditAudioSeconds : undefined,
          externalReference,
          environment,
          integrationSource,
          billingLifecycleState: 'pendente',
        };
        await savePurchaseOrder(order);

        if (orderType === 'license') {
          await updateOffice({ ...office, ownerDocument: doc, paymentStatus: 'pendente' });
        } else if (doc !== office.ownerDocument) {
          await updateOffice({ ...office, ownerDocument: doc });
        }

        await appendAccessLog({
          officeId: office.id,
          userId: lawyer.id,
          userName: lawyer.name,
          action: `Iniciou checkout Asaas (${integrationSource === 'avatix_pay' ? 'Avatix Pay' : 'Legado'}): ${description} (${(amountCents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })})`,
          targetType: 'billing',
          targetId: order.id,
          targetLabel: office.name,
        });

        res.status(201).json({ order });
      } catch (err) {
        const message = sanitizeIntegrationError(err, [createdWithKey, avatixCfg?.webhookToken]);
        res.status(503).json({ error: message || 'Não foi possível gerar cobrança no Asaas.' });
      }
    })
  );

  // Create recurring subscription in backend (externalReference: JUSTRIAGEM|ID_INTERNO; NO webhooks created in Asaas)
  app.post(
    '/api/billing/subscription',
    requireOfficeUser,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
      const session = req.authSession!;
      const { lawyer, office } = await getLawyerAndOffice(session);

      if (office.status !== 'ativo') {
        res.status(403).json({
          error: 'Adquira primeiro a licença definitiva (R$ 400) para ativar assinatura de manutenção trimestral.',
        });
        return;
      }

      const avatixCfg = await getAvatixPayRuntimeConfig();
      if (!avatixCfg) {
        res.status(503).json({
          error: 'Integração Asaas / Avatix Pay ainda não configurada pelo administrador.',
        });
        return;
      }

      const { ownerCpfCnpj } = req.body ?? {};
      const doc =
        typeof ownerCpfCnpj === 'string' && ownerCpfCnpj.trim()
          ? ownerCpfCnpj.trim()
          : office.ownerDocument;
      if (!doc) {
        res.status(400).json({ error: 'Informe o CPF ou CNPJ para emissão da assinatura.' });
        return;
      }

      const pkg = ADDON_PACKAGES.quarterly_plan;
      const orderId = `ord-${crypto.randomUUID().slice(0, 8)}`;
      const externalReference = buildExternalReference(avatixCfg.appCode, orderId);

      try {
        const subResult = await createAsaasSubscriptionWithConfig({
          apiKey: avatixCfg.apiKey,
          environment: avatixCfg.environment,
          officeId: office.id,
          officeName: office.name,
          ownerEmail: office.ownerEmail,
          ownerCpfCnpj: doc,
          valueCents: pkg.amountCents,
          cycle: 'QUARTERLY',
          externalReference,
          description: pkg.description,
        });

        await applySubscriptionEventOrdered({
          subscriptionId: subResult.subscriptionId,
          officeId: office.id,
          orderId,
          externalReference,
          environment: avatixCfg.environment,
          eventId: `sub-create:${subResult.subscriptionId}`,
          eventType: 'SUBSCRIPTION_CREATED',
          eventCreatedAt: new Date().toISOString(),
          status: subResult.status,
          valueCents: pkg.amountCents,
          cycle: subResult.cycle,
        });

        await appendAccessLog({
          officeId: office.id,
          userId: lawyer.id,
          userName: lawyer.name,
          action: `Criou assinatura trimestral via Avatix Pay (${externalReference})`,
          targetType: 'billing',
          targetId: subResult.subscriptionId,
          targetLabel: office.name,
        });

        res.status(201).json({
          subscriptionId: subResult.subscriptionId,
          externalReference,
          status: subResult.status,
          cycle: subResult.cycle,
          nextDueDate: subResult.nextDueDate,
          environment: avatixCfg.environment,
        });
      } catch (err) {
        const message = sanitizeIntegrationError(err, [avatixCfg.apiKey, avatixCfg.webhookToken]);
        res.status(503).json({ error: message || 'Não foi possível criar assinatura no Asaas.' });
      }
    })
  );

  app.get(
    '/api/billing/status',
    requireOfficeUser,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
      const { office } = await getLawyerAndOffice(req.authSession!);
      const [orders, avatixCfg] = await Promise.all([
        getOrdersByOffice(office.id),
        getAvatixPayRuntimeConfig(),
      ]);
      const requestedOrderId =
        typeof req.query.orderId === 'string' ? req.query.orderId.trim() : '';
      const requestedType =
        typeof req.query.orderType === 'string' ? req.query.orderType.trim() : '';

      let order: PurchaseOrder | null = orders[0] ?? null;
      if (requestedOrderId) {
        order = orders.find((o) => o.id === requestedOrderId) ?? null;
      } else if (requestedType) {
        order =
          orders.find((o) => (o.orderType ?? 'license') === requestedType) ?? null;
      }

      res.json({
        office,
        order,
        orders,
        usage: buildOfficeUsageSummary(office),
        asaasConfigured: Boolean(avatixCfg) || isAsaasConfigured(),
      });
    })
  );

  // ---------- Avatix Pay Webhook Receptor (Authoritative verification + persist before 200) ----------
  app.post(
    '/api/webhooks/avatix-pay',
    wrapAsync(async (req, res) => {
      const tokenHeader = req.headers['asaas-access-token'];
      const receivedToken = Array.isArray(tokenHeader) ? tokenHeader[0] : tokenHeader;
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const rawEvent = typeof body.event === 'string' ? body.event.trim() : '';
      const rawEventId = typeof body.id === 'string' ? body.id.trim() : '';
      const rawDateCreated = typeof body.dateCreated === 'string' ? body.dateCreated.trim() : null;
      const paymentObj =
        body.payment && typeof body.payment === 'object'
          ? (body.payment as Record<string, unknown>)
          : null;
      const subscriptionObj =
        body.subscription && typeof body.subscription === 'object'
          ? (body.subscription as Record<string, unknown>)
          : null;

      const paymentId = typeof paymentObj?.id === 'string' ? paymentObj.id.trim() : null;
      const subscriptionId =
        typeof subscriptionObj?.id === 'string'
          ? subscriptionObj.id.trim()
          : typeof paymentObj?.subscription === 'string'
            ? paymentObj.subscription.trim()
            : null;
      const externalReference =
        typeof paymentObj?.externalReference === 'string'
          ? paymentObj.externalReference.trim()
          : typeof subscriptionObj?.externalReference === 'string'
            ? subscriptionObj.externalReference.trim()
            : null;

      const safeEventId =
        rawEventId ||
        `${rawEvent || 'unknown'}:${paymentId || subscriptionId || 'sem-id'}:${rawDateCreated || Date.now()}`;
      const receivedAt = new Date().toISOString();
      const payloadSanitized = buildSanitizedWebhookPayload(body);

      const matchedCfg = await findAvatixPayConfigByWebhookToken(receivedToken);
      if (!matchedCfg) {
        if (rawEvent) {
          await saveWebhookEvent({
            eventId: `rejected-${safeEventId}`,
            eventType: rawEvent,
            environment: 'sandbox',
            appCode: null,
            paymentId,
            subscriptionId,
            externalReference,
            processingStatus: 'rejected',
            outcomeMessage: 'Token asaas-access-token ausente ou inválido.',
            receivedAt,
            processedAt: new Date().toISOString(),
            eventCreatedAt: rawDateCreated,
            isTest: false,
            payloadSanitized,
          });
        }
        res.status(401).json({ error: 'Token asaas-access-token inválido.' });
        return;
      }

      if (!rawEvent) {
        await saveWebhookEvent({
          eventId: safeEventId,
          eventType: 'INVALID_PAYLOAD',
          environment: matchedCfg.environment,
          appCode: matchedCfg.appCode,
          paymentId,
          subscriptionId,
          externalReference,
          processingStatus: 'rejected',
          outcomeMessage: 'Campo "event" ausente no JSON recebido.',
          receivedAt,
          processedAt: new Date().toISOString(),
          eventCreatedAt: rawDateCreated,
          isTest: false,
          payloadSanitized,
        });
        res.status(400).json({ error: 'Payload de webhook inválido.' });
        return;
      }

      await recordAvatixPayWebhookTimestamp(matchedCfg.environment);

      // Ignore events explicitly belonging to another application code
      const parsedRef = parseExternalReference(externalReference);
      if (parsedRef && parsedRef.appCode !== matchedCfg.appCode) {
        await saveWebhookEvent({
          eventId: safeEventId,
          eventType: rawEvent,
          environment: matchedCfg.environment,
          appCode: parsedRef.appCode,
          paymentId,
          subscriptionId,
          externalReference,
          processingStatus: 'ignored',
          outcomeMessage: `Evento ignorado: código "${parsedRef.appCode}" diferente de "${matchedCfg.appCode}".`,
          receivedAt,
          processedAt: new Date().toISOString(),
          eventCreatedAt: rawDateCreated,
          isTest: false,
          payloadSanitized,
        });
        res.status(200).json({ ok: true, status: 'ignored', reason: 'app_code_mismatch' });
        return;
      }

      // Check eventId idempotency BEFORE side effects
      const existingEvent = await getWebhookEventByEventId(safeEventId);
      if (
        existingEvent &&
        (existingEvent.processingStatus === 'processed' ||
          existingEvent.processingStatus === 'idempotent' ||
          existingEvent.processingStatus === 'ignored')
      ) {
        res.status(200).json({
          ok: true,
          idempotent: true,
          status: existingEvent.processingStatus,
        });
        return;
      }

      // Branch A: Payment events (authoritative confirmation in Asaas BEFORE granting access)
      if (rawEvent.startsWith('PAYMENT_') && paymentId) {
        const order = await findOrderByExternalReferenceOrPaymentId({
          externalReference,
          asaasPaymentId: paymentId,
        });

        if (!order) {
          await saveWebhookEvent({
            eventId: safeEventId,
            eventType: rawEvent,
            environment: matchedCfg.environment,
            appCode: matchedCfg.appCode,
            paymentId,
            subscriptionId,
            externalReference,
            processingStatus: 'ignored',
            outcomeMessage: 'Nenhum pedido interno localizado para esta cobrança.',
            receivedAt,
            processedAt: new Date().toISOString(),
            eventCreatedAt: rawDateCreated,
            isTest: false,
            payloadSanitized,
          });
          res.status(200).json({ ok: true, status: 'ignored', reason: 'order_not_found' });
          return;
        }

        if (!matchedCfg.apiKey) {
          await saveWebhookEvent({
            eventId: safeEventId,
            eventType: rawEvent,
            environment: matchedCfg.environment,
            appCode: matchedCfg.appCode,
            paymentId,
            subscriptionId,
            externalReference,
            processingStatus: 'error',
            outcomeMessage: 'Chave de API do Asaas ausente para confirmar cobrança antes de liberar acesso.',
            receivedAt,
            processedAt: null,
            eventCreatedAt: rawDateCreated,
            isTest: false,
            payloadSanitized,
          });
          res.status(503).json({ error: 'Chave de API do Asaas não configurada para validação.' });
          return;
        }

        let verifiedPayment;
        try {
          verifiedPayment = await fetchAsaasPaymentById({
            apiKey: matchedCfg.apiKey,
            environment: matchedCfg.environment,
            paymentId,
          });
        } catch (err) {
          const safeMsg = sanitizeIntegrationError(err, [matchedCfg.apiKey, matchedCfg.webhookToken]);
          await saveWebhookEvent({
            eventId: safeEventId,
            eventType: rawEvent,
            environment: matchedCfg.environment,
            appCode: matchedCfg.appCode,
            paymentId,
            subscriptionId,
            externalReference,
            processingStatus: 'error',
            outcomeMessage: safeMsg,
            receivedAt,
            processedAt: null,
            eventCreatedAt: rawDateCreated,
            isTest: false,
            payloadSanitized,
          });
          res.status(503).json({ error: 'Não foi possível confirmar a cobrança no Asaas agora. Tente reenviar.' });
          return;
        }

        // Verify ALL 5 invariants: payment id, externalReference, customer, value, and status
        const expectedRef = order.externalReference || null;
        const verifiedParsedRef = parseExternalReference(verifiedPayment.externalReference);
        const refValid = expectedRef
          ? verifiedPayment.externalReference === expectedRef
          : verifiedParsedRef
            ? verifiedParsedRef.appCode === matchedCfg.appCode && verifiedParsedRef.internalId === order.id
            : true;
        const customerValid = !order.asaasCustomerId || verifiedPayment.customer === order.asaasCustomerId;
        const valueValid = Math.round(verifiedPayment.value * 100) === order.amountCents;
        const statusValid = doesAsaasStatusMatchEvent(rawEvent, verifiedPayment.status);

        if (verifiedPayment.id !== paymentId || !refValid || !customerValid || !valueValid || !statusValid) {
          const mismatchReasons: string[] = [];
          if (verifiedPayment.id !== paymentId) mismatchReasons.push('id da cobrança divergente');
          if (!refValid) mismatchReasons.push('externalReference divergente');
          if (!customerValid) mismatchReasons.push('cliente divergente');
          if (!valueValid) mismatchReasons.push('valor divergente');
          if (!statusValid) mismatchReasons.push(`situação Asaas (${verifiedPayment.status}) incompatível com ${rawEvent}`);

          const outcomeMessage = `Verificação no Asaas recusada: ${mismatchReasons.join('; ')}.`;
          await saveWebhookEvent({
            eventId: safeEventId,
            eventType: rawEvent,
            environment: matchedCfg.environment,
            appCode: matchedCfg.appCode,
            paymentId,
            subscriptionId,
            externalReference: verifiedPayment.externalReference ?? externalReference,
            processingStatus: 'rejected',
            outcomeMessage,
            receivedAt,
            processedAt: new Date().toISOString(),
            eventCreatedAt: rawDateCreated,
            isTest: false,
            payloadSanitized,
          });
          res.status(200).json({ ok: false, status: 'rejected', reason: mismatchReasons });
          return;
        }

        const outcome = await applyVerifiedPaymentEventIdempotent({
          order,
          asaasPaymentId: verifiedPayment.id,
          eventId: safeEventId,
          eventType: rawEvent,
          eventCreatedAt: rawDateCreated,
          asaasStatus: verifiedPayment.status,
          environment: matchedCfg.environment,
        });

        // Persist event BEFORE returning HTTP 200
        await saveWebhookEvent({
          eventId: safeEventId,
          eventType: rawEvent,
          environment: matchedCfg.environment,
          appCode: matchedCfg.appCode,
          paymentId: verifiedPayment.id,
          subscriptionId: verifiedPayment.subscription ?? subscriptionId,
          externalReference: verifiedPayment.externalReference ?? externalReference,
          processingStatus: outcome.status,
          outcomeMessage: outcome.message,
          receivedAt,
          processedAt: new Date().toISOString(),
          eventCreatedAt: rawDateCreated,
          isTest: false,
          payloadSanitized,
        });

        res.status(200).json({
          ok: true,
          status: outcome.status,
          idempotent: outcome.status === 'idempotent',
          orderType: outcome.order.orderType ?? 'license',
          billingLifecycleState: outcome.order.billingLifecycleState ?? 'confirmado',
        });
        return;
      }

      // Branch B: Subscription events (ordered by event timestamp)
      if (rawEvent.startsWith('SUBSCRIPTION_') && subscriptionId) {
        let verifiedStatus =
          typeof subscriptionObj?.status === 'string' ? subscriptionObj.status : 'UNKNOWN';
        let verifiedValueCents =
          typeof subscriptionObj?.value === 'number' ? Math.round(subscriptionObj.value * 100) : 0;
        let verifiedCycle =
          typeof subscriptionObj?.cycle === 'string' ? subscriptionObj.cycle : 'QUARTERLY';
        let verifiedRef = externalReference || '';

        if (matchedCfg.apiKey) {
          try {
            const fetchedSub = await fetchAsaasSubscriptionById({
              apiKey: matchedCfg.apiKey,
              environment: matchedCfg.environment,
              subscriptionId,
            });
            verifiedStatus = fetchedSub.status;
            verifiedValueCents = Math.round(fetchedSub.value * 100);
            verifiedCycle = fetchedSub.cycle;
            verifiedRef = fetchedSub.externalReference ?? verifiedRef;
          } catch (err) {
            const safeMsg = sanitizeIntegrationError(err, [matchedCfg.apiKey, matchedCfg.webhookToken]);
            await saveWebhookEvent({
              eventId: safeEventId,
              eventType: rawEvent,
              environment: matchedCfg.environment,
              appCode: matchedCfg.appCode,
              paymentId,
              subscriptionId,
              externalReference,
              processingStatus: 'error',
              outcomeMessage: safeMsg,
              receivedAt,
              processedAt: null,
              eventCreatedAt: rawDateCreated,
              isTest: false,
              payloadSanitized,
            });
            res.status(503).json({ error: 'Não foi possível confirmar a assinatura no Asaas agora.' });
            return;
          }
        }

        const subParsedRef = parseExternalReference(verifiedRef);
        if (subParsedRef && subParsedRef.appCode !== matchedCfg.appCode) {
          await saveWebhookEvent({
            eventId: safeEventId,
            eventType: rawEvent,
            environment: matchedCfg.environment,
            appCode: subParsedRef.appCode,
            paymentId,
            subscriptionId,
            externalReference: verifiedRef,
            processingStatus: 'ignored',
            outcomeMessage: `Assinatura pertence a outro código de aplicativo (${subParsedRef.appCode}).`,
            receivedAt,
            processedAt: new Date().toISOString(),
            eventCreatedAt: rawDateCreated,
            isTest: false,
            payloadSanitized,
          });
          res.status(200).json({ ok: true, status: 'ignored' });
          return;
        }

        const relatedOrder = verifiedRef
          ? await findOrderByExternalReferenceOrPaymentId({ externalReference: verifiedRef })
          : null;

        const subOutcome = await applySubscriptionEventOrdered({
          subscriptionId,
          officeId: relatedOrder?.officeId ?? '',
          orderId: relatedOrder?.id ?? subParsedRef?.internalId ?? null,
          externalReference: verifiedRef,
          environment: matchedCfg.environment,
          eventId: safeEventId,
          eventType: rawEvent,
          eventCreatedAt: rawDateCreated,
          status: verifiedStatus,
          valueCents: verifiedValueCents,
          cycle: verifiedCycle,
        });

        // Persist event BEFORE returning HTTP 200
        await saveWebhookEvent({
          eventId: safeEventId,
          eventType: rawEvent,
          environment: matchedCfg.environment,
          appCode: matchedCfg.appCode,
          paymentId,
          subscriptionId,
          externalReference: verifiedRef || null,
          processingStatus: subOutcome.status,
          outcomeMessage: subOutcome.message,
          receivedAt,
          processedAt: new Date().toISOString(),
          eventCreatedAt: rawDateCreated,
          isTest: false,
          payloadSanitized,
        });

        res.status(200).json({ ok: true, status: subOutcome.status });
        return;
      }

      // Unhandled informational event — persist BEFORE returning HTTP 200
      await saveWebhookEvent({
        eventId: safeEventId,
        eventType: rawEvent,
        environment: matchedCfg.environment,
        appCode: matchedCfg.appCode,
        paymentId,
        subscriptionId,
        externalReference,
        processingStatus: 'ignored',
        outcomeMessage: `Evento ${rawEvent} recebido e registrado sem alteração de acesso.`,
        receivedAt,
        processedAt: new Date().toISOString(),
        eventCreatedAt: rawDateCreated,
        isTest: false,
        payloadSanitized,
      });
      res.status(200).json({ ok: true, status: 'ignored' });
    })
  );

  // ---------- Legacy Asaas Webhook (PRESERVED until existing charges are migrated) ----------
  app.post(
    '/api/webhooks/asaas',
    wrapAsync(async (req, res) => {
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
        const result = await activateOfficeFromOrderIdempotent({
          asaasPaymentId: paymentId,
          eventId: safeEventId,
        });
        res.json({
          ok: true,
          idempotent: result.alreadyPaid,
          orderType: result.order?.orderType ?? 'license',
          activated: Boolean(result.office && result.office.status === 'ativo'),
        });
        return;
      }

      if (
        event === 'PAYMENT_OVERDUE' ||
        event === 'PAYMENT_DELETED' ||
        event === 'PAYMENT_REFUNDED'
      ) {
        await markOrderFailedFromWebhook({
          asaasPaymentId: paymentId,
          eventId: safeEventId,
          eventName: event,
        });
        res.json({ ok: true, status: 'falhou' });
        return;
      }

      res.json({ ok: true, ignored: event });
    })
  );

  // ---------- Admin Panel Routes (Metadata ONLY — ZERO client narratives) ----------
  app.get(
    '/api/admin/overview',
    requireAdmin,
    wrapAsync(async (_req, res) => {
      res.json(await getAdminOverview());
    })
  );

  // ---------- Admin → Integrações → Asaas / Avatix Pay ----------
  app.get(
    '/api/admin/integrations/avatix-pay',
    requireAdmin,
    wrapAsync(async (req, res) => {
      const payload = await getAvatixPayAdminPublicView({
        webhookUrl: resolveAvatixPayWebhookUrl(req),
        legacyEnvConfigured: isAsaasConfigured(),
      });
      res.json(payload);
    })
  );

  app.put(
    '/api/admin/integrations/avatix-pay',
    requireAdmin,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
      const env = normalizeAsaasEnv(req.body?.environment);
      if (!env) {
        res.status(400).json({ error: 'Selecione um ambiente válido (Sandbox ou Produção).' });
        return;
      }

      const admin = await getLawyerById(req.authSession!.userId);
      const { appCode, apiKey, webhookToken, setActive } = req.body ?? {};
      const cleanApiKey = typeof apiKey === 'string' ? apiKey.trim() : '';
      const cleanToken = typeof webhookToken === 'string' ? webhookToken.trim() : '';

      try {
        await saveAvatixPayEnvConfig({
          environment: env,
          appCode: typeof appCode === 'string' ? appCode : undefined,
          apiKey: cleanApiKey || undefined,
          webhookToken: cleanToken || undefined,
          setActive: Boolean(setActive),
          adminEmail: admin?.email ?? 'comercial@avatix.com.br',
        });

        const payload = await getAvatixPayAdminPublicView({
          webhookUrl: resolveAvatixPayWebhookUrl(req),
          legacyEnvConfigured: isAsaasConfigured(),
        });
        res.json(payload);
      } catch (err) {
        const message = sanitizeIntegrationError(err, [cleanApiKey, cleanToken]);
        res.status(400).json({ error: message });
      }
    })
  );

  app.post(
    '/api/admin/integrations/avatix-pay/test-connection',
    requireAdmin,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
      const env = normalizeAsaasEnv(req.body?.environment) ?? 'sandbox';
      const providedKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
      const runtimeCfg = await getAvatixPayRuntimeConfig(env);
      const apiKeyToTest = providedKey || runtimeCfg?.apiKey || '';

      if (!apiKeyToTest) {
        res.status(400).json({
          ok: false,
          message: `Informe ou salve uma chave de API do Asaas para o ambiente ${env === 'production' ? 'Produção' : 'Sandbox'} antes de testar.`,
        });
        return;
      }

      const result = await testAsaasConnection({ apiKey: apiKeyToTest, environment: env });
      await recordAvatixPayConnectionTestResult({
        environment: env,
        ok: result.ok,
        message: result.message,
      });

      res.status(result.ok ? 200 : 400).json(result);
    })
  );

  app.post(
    '/api/admin/integrations/avatix-pay/test-webhook',
    requireAdmin,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
      const env = normalizeAsaasEnv(req.body?.environment) ?? 'sandbox';
      const runtimeCfg = await getAvatixPayRuntimeConfig(env);
      const appCode = runtimeCfg?.appCode || 'JUSTRIAGEM';
      const now = new Date().toISOString();
      const eventId = `test-avatix-pay-${crypto.randomUUID().slice(0, 8)}`;

      await saveWebhookEvent({
        eventId,
        eventType: 'TEST_RECEPTION',
        environment: env,
        appCode,
        paymentId: null,
        subscriptionId: null,
        externalReference: `${appCode}|TESTE-RECEBIMENTO`,
        processingStatus: 'processed',
        outcomeMessage:
          'Teste interno de recebimento persistido com sucesso no banco antes da resposta HTTP 200 (nenhuma licença ou pedido real foi alterado).',
        receivedAt: now,
        processedAt: now,
        eventCreatedAt: now,
        isTest: true,
        payloadSanitized: {
          test: true,
          environment: env,
          appCode,
          externalReference: `${appCode}|TESTE-RECEBIMENTO`,
          tokenConfigured: Boolean(runtimeCfg?.webhookToken),
        },
      });
      await recordAvatixPayWebhookTimestamp(env);

      res.json({
        ok: true,
        eventId,
        webhookUrl: resolveAvatixPayWebhookUrl(req),
        message: runtimeCfg?.webhookToken
          ? 'Receptor validado e evento de teste gravado com sucesso antes do HTTP 200. Nenhuma conta real foi alterada.'
          : 'Evento de teste gravado com sucesso. Atenção: salve também o token exclusivo do aplicativo para validar requisições externas do Avatix Pay.',
      });
    })
  );

  app.post(
    '/api/admin/offices/:id/status',
    requireAdmin,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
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

      const admin = await getLawyerById(req.authSession!.userId);
      const result = await adminSetOfficeStatus({
        adminEmail: admin?.email ?? 'comercial@avatix.com.br',
        officeId: req.params.id,
        status,
        reason,
      });

      if (result.error) {
        res.status(404).json({ error: result.error });
        return;
      }

      res.json(await getAdminOverview());
    })
  );

  // ---------- Scheduled & On-Demand Encrypted Backups ----------
  app.get(
    '/api/admin/backups',
    requireAdmin,
    wrapAsync(async (_req, res) => {
      const backups = await listBackupSnapshots();
      res.json({ backups });
    })
  );

  app.post(
    '/api/admin/backup/export',
    requireAdmin,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
      const admin = await getLawyerById(req.authSession!.userId);
      const { summary, snapshot } = await exportEncryptedBackupSnapshot(
        admin?.email ?? 'comercial@avatix.com.br'
      );
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="justriagem-backup-${summary.id}.json"`
      );
      res.send(JSON.stringify(snapshot, null, 2));
    })
  );

  app.post(
    '/api/internal/backup',
    wrapAsync(async (req, res) => {
      const headerSecret = req.headers['x-backup-secret'];
      const secret = Array.isArray(headerSecret) ? headerSecret[0] : headerSecret;
      if (!verifyBackupCronSecret(secret)) {
        res.status(401).json({ error: 'Segredo de backup agendado inválido.' });
        return;
      }
      const { summary } = await exportEncryptedBackupSnapshot('cloud-scheduler@avatix');
      res.status(201).json({ ok: true, summary });
    })
  );

  // ---------- Office Team & Permissions (NO 2FA / TOTP) ----------
  app.post(
    '/api/team/members',
    requireOfficeUser,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
      const session = req.authSession!;
      const { lawyer, office } = await getLawyerAndOffice(session);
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
        res
          .status(400)
          .json({ error: 'Informe nome, e-mail e senha inicial (mín. 6 caracteres).' });
        return;
      }

      const result = await addTeamMemberToOffice({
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

      await appendAccessLog({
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
        officeMembers: await getMembersByOffice(office.id),
      });
    })
  );

  app.patch(
    '/api/team/members/:id',
    requireOfficeUser,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
      const session = req.authSession!;
      const { lawyer, office } = await getLawyerAndOffice(session);
      if (lawyer.role !== 'Titular') {
        res.status(403).json({ error: 'Apenas sócios titulares podem alterar permissões.' });
        return;
      }
      if (req.params.id === lawyer.id && req.body?.active === false) {
        res.status(400).json({ error: 'Você não pode desativar o próprio acesso.' });
        return;
      }

      const updated = await updateTeamMemberInOffice({
        officeId: office.id,
        memberId: req.params.id,
        role: req.body?.role,
        active: req.body?.active,
      });

      if (!updated) {
        res.status(404).json({ error: 'Usuário não encontrado neste escritório.' });
        return;
      }

      await appendAccessLog({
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
        officeMembers: await getMembersByOffice(office.id),
      });
    })
  );

  // ---------- Intake & AI (Facts strictly from narrative; AI suggestions separated) ----------
  app.post(
    '/api/intake/transcribe',
    requireOfficeUser,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
      const session = req.authSession!;
      const { office } = await getLawyerAndOffice(session);
      const { base64Audio, mimeType, durationSeconds } = req.body ?? {};
      if (typeof base64Audio !== 'string' || !base64Audio.trim()) {
        res.status(400).json({ error: 'Envie os dados de áudio em base64.' });
        return;
      }
      const safeMime =
        typeof mimeType === 'string' && mimeType.startsWith('audio/')
          ? mimeType.split(';')[0]
          : 'audio/webm';

      // Conservative server-side duration estimate to block spoofed duration claims
      const decodedBytes = Math.floor((base64Audio.trim().length * 3) / 4);
      if (decodedBytes > 10 * 1024 * 1024) {
        res.status(400).json({ error: 'O arquivo de áudio excede o limite de 10 MB.' });
        return;
      }
      const bytesPerSecFloor = safeMime.includes('wav') || safeMime.includes('pcm') ? 88200 : 16000;
      const estimatedBySizeSeconds = Math.max(1, Math.ceil(decodedBytes / bytesPerSecFloor));
      const reportedSeconds =
        typeof durationSeconds === 'number' && Number.isFinite(durationSeconds) && durationSeconds > 0
          ? Math.ceil(durationSeconds)
          : 0;
      const chargedSeconds = Math.max(reportedSeconds, estimatedBySizeSeconds);

      const usageBefore = buildOfficeUsageSummary(office);
      if (usageBefore.audioTotalRemainingSeconds <= 0) {
        res.status(403).json({
          code: 'AUDIO_LIMIT_REACHED',
          usage: usageBefore,
          error:
            office.status === 'demo'
              ? 'Você atingiu o limite de áudio da demonstração gratuita. Envie o relato por texto ou adquira a licença definitiva.'
              : 'Você atingiu o limite mensal de áudio incluído na licença (30 min/mês). A triagem por texto continua ilimitada — ou compre um pacote extra na aba Plano.',
        });
        return;
      }

      if (chargedSeconds > usageBefore.audioTotalRemainingSeconds) {
        const remainingMin = Math.floor(usageBefore.audioTotalRemainingSeconds / 60);
        const remainingSec = usageBefore.audioTotalRemainingSeconds % 60;
        const neededMin = Math.ceil(chargedSeconds / 60);
        res.status(403).json({
          code: 'AUDIO_LIMIT_REACHED',
          usage: usageBefore,
          error: `Saldo insuficiente de áudio para este envio (~${neededMin} min estimado; restam ${remainingMin} min ${remainingSec}s). A triagem por texto continua ilimitada — ou compre um pacote extra na aba Plano.`,
        });
        return;
      }

      try {
        const result = await transcribeClientAudio({
          base64Audio,
          mimeType: safeMime,
        });
        const consumed = await consumeOfficeAudioSeconds(office.id, chargedSeconds);
        res.json({
          ...result,
          chargedSeconds,
          usage: consumed.summary,
        });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Falha ao transcrever o áudio do cliente.';
        res.status(502).json({ error: message });
      }
    })
  );

  app.post(
    '/api/cases',
    requireOfficeUser,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
      const session = req.authSession!;
      const { lawyer, office } = await getLawyerAndOffice(session);

      if (office.status === 'demo' && office.demoCaseLimit > 0) {
        const currentCount = await countCasesByOffice(office.id);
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

      await saveCaseEncrypted(newCase, true);
      await appendAccessLog({
        officeId: office.id,
        userId: lawyer.id,
        userName: lawyer.name,
        action: `Cadastrou atendimento e registrou consentimento LGPD (${LGPD_TERM_CURRENT.version})`,
        targetType: 'case',
        targetId: newCase.id,
        targetLabel: newCase.clientName,
      });

      res.status(201).json({ caseItem: newCase });
    })
  );

  app.post(
    '/api/cases/:id/audit-view',
    requireOfficeUser,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
      const { lawyer, office } = await getLawyerAndOffice(req.authSession!);
      const existing = await getCaseByIdForOffice(req.params.id, office.id);
      if (!existing) {
        res.status(404).json({ error: 'Atendimento não encontrado neste escritório.' });
        return;
      }

      await appendAccessLog({
        officeId: office.id,
        userId: lawyer.id,
        userName: lawyer.name,
        action: 'Abriu o relato original para conferência',
        targetType: 'case',
        targetId: existing.id,
        targetLabel: existing.clientName,
      });

      res.json({ ok: true });
    })
  );

  app.patch(
    '/api/cases/:id/sheet',
    requireOfficeUser,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
      const { lawyer, office } = await getLawyerAndOffice(req.authSession!);
      const existing = await getCaseByIdForOffice(req.params.id, office.id);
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

      await saveCaseEncrypted(updated);
      await appendAccessLog({
        officeId: office.id,
        userId: lawyer.id,
        userName: lawyer.name,
        action: 'Editou a ficha de triagem',
        targetType: 'case',
        targetId: updated.id,
        targetLabel: updated.clientName,
      });

      res.json({ caseItem: updated });
    })
  );

  app.post(
    '/api/cases/:id/attachments',
    requireOfficeUser,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
      const { lawyer, office } = await getLawyerAndOffice(req.authSession!);
      const existing = await getCaseByIdForOffice(req.params.id, office.id);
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

      await saveCaseEncrypted(updated);
      await appendAccessLog({
        officeId: office.id,
        userId: lawyer.id,
        userName: lawyer.name,
        action: `Anexou documento do cliente (${attachment.fileName})`,
        targetType: 'case',
        targetId: updated.id,
        targetLabel: updated.clientName,
      });

      res.status(201).json({ caseItem: updated });
    })
  );

  app.delete(
    '/api/cases/:id/attachments/:attId',
    requireOfficeUser,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
      const { lawyer, office } = await getLawyerAndOffice(req.authSession!);
      const existing = await getCaseByIdForOffice(req.params.id, office.id);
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
      await saveCaseEncrypted(updated);

      await appendAccessLog({
        officeId: office.id,
        userId: lawyer.id,
        userName: lawyer.name,
        action: `Removeu anexo (${target.fileName})`,
        targetType: 'case',
        targetId: updated.id,
        targetLabel: updated.clientName,
      });

      res.json({ caseItem: updated });
    })
  );

  app.post(
    '/api/cases/:id/confirm-review',
    requireOfficeUser,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
      const { lawyer, office } = await getLawyerAndOffice(req.authSession!);
      const existing = await getCaseByIdForOffice(req.params.id, office.id);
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

      await saveCaseEncrypted(updated);
      await appendAccessLog({
        officeId: office.id,
        userId: lawyer.id,
        userName: lawyer.name,
        action: `Confirmou revisão obrigatória da ficha (${lawyer.oab})`,
        targetType: 'case',
        targetId: updated.id,
        targetLabel: updated.clientName,
      });

      res.json({ caseItem: updated });
    })
  );

  app.post(
    '/api/deadlines',
    requireOfficeUser,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
      const { lawyer, office } = await getLawyerAndOffice(req.authSession!);
      const { caseId, title, dueDate, deadlineType, assignedToId, emailNotify, sourceNote } =
        req.body ?? {};

      if (typeof caseId !== 'string' || typeof title !== 'string' || typeof dueDate !== 'string') {
        res.status(400).json({ error: 'Informe atendimento, descrição e data do prazo.' });
        return;
      }

      const caseItem = await getCaseByIdForOffice(caseId, office.id);
      if (!caseItem) {
        res.status(404).json({ error: 'Atendimento não encontrado neste escritório.' });
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
        res.status(400).json({ error: 'Selecione uma data válida para o prazo.' });
        return;
      }

      const officeMembers = await getMembersByOffice(office.id);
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
        alertsAck: { days7: false, days3: false, days1: false },
      };

      await saveDeadline(dl);
      await appendAccessLog({
        officeId: office.id,
        userId: lawyer.id,
        userName: lawyer.name,
        action: `Registrou prazo ${dl.deadlineType} (${dueDate}) atribuído a ${dl.assignedToName}`,
        targetType: 'deadline',
        targetId: dl.id,
        targetLabel: dl.title,
      });

      res.status(201).json({ deadline: dl });
    })
  );

  app.patch(
    '/api/deadlines/:id',
    requireOfficeUser,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
      const { lawyer, office } = await getLawyerAndOffice(req.authSession!);
      const existing = await getDeadlineForOffice(req.params.id, office.id);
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

      await saveDeadline(updated);
      await appendAccessLog({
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
    })
  );

  app.post(
    '/api/proposals',
    requireOfficeUser,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
      const { lawyer, office } = await getLawyerAndOffice(req.authSession!);
      const { caseId, amountCents, paymentTerms, scopeSummary, validUntil } = req.body ?? {};

      if (typeof caseId !== 'string') {
        res.status(400).json({ error: 'Atendimento obrigatório.' });
        return;
      }
      const caseItem = await getCaseByIdForOffice(caseId, office.id);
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

      await saveProposal(proposal);

      const updatedCase: LegalCase = {
        ...caseItem,
        status: caseItem.status === 'pago' ? 'pago' : 'proposta_enviada',
        updatedAt: new Date().toISOString(),
      };
      await saveCaseEncrypted(updatedCase);

      await appendAccessLog({
        officeId: office.id,
        userId: lawyer.id,
        userName: lawyer.name,
        action: `Gerou proposta e cobrança Pix (${(proposal.amountCents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })})`,
        targetType: 'fee',
        targetId: proposal.id,
        targetLabel: caseItem.clientName,
      });

      res.status(201).json({ proposal, caseItem: updatedCase });
    })
  );

  app.post(
    '/api/proposals/:id/mark-paid',
    requireOfficeUser,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
      const { lawyer, office } = await getLawyerAndOffice(req.authSession!);
      const existing = await getProposalForOffice(req.params.id, office.id);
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
      await saveProposal(updatedProp);

      const relatedCase = await getCaseByIdForOffice(existing.caseId, office.id);
      let updatedCase: LegalCase | null = null;
      if (relatedCase) {
        updatedCase = {
          ...relatedCase,
          status: 'pago',
          updatedAt: now,
        };
        await saveCaseEncrypted(updatedCase);
      }

      await appendAccessLog({
        officeId: office.id,
        userId: lawyer.id,
        userName: lawyer.name,
        action: `Registrou baixa manual do pagamento Pix (${updatedProp.paymentNote})`,
        targetType: 'fee',
        targetId: updatedProp.id,
        targetLabel: relatedCase?.clientName ?? updatedProp.id,
      });

      res.json({ proposal: updatedProp, caseItem: updatedCase });
    })
  );

  app.get(
    '/api/cases/:id/export',
    requireOfficeUser,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
      const { lawyer, office } = await getLawyerAndOffice(req.authSession!);
      const existing = await getCaseByIdForOffice(req.params.id, office.id);
      if (!existing) {
        res.status(404).json({ error: 'Atendimento não encontrado neste escritório.' });
        return;
      }

      const [allDeadlines, allProposals] = await Promise.all([
        getDeadlinesByOffice(office.id),
        getProposalsByOffice(office.id),
      ]);
      const caseDeadlines = allDeadlines.filter((d) => d.caseId === existing.id);
      const caseProposals = allProposals.filter((p) => p.caseId === existing.id);

      await appendAccessLog({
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
    })
  );

  app.delete(
    '/api/cases/:id',
    requireOfficeUser,
    wrapAsync(async (req: AuthenticatedRequest, res) => {
      const { lawyer, office } = await getLawyerAndOffice(req.authSession!);
      if (lawyer.role !== 'Titular') {
        res.status(403).json({
          error: 'Apenas sócios titulares podem excluir definitivamente os dados de um cliente.',
        });
        return;
      }

      const existing = await getCaseByIdForOffice(req.params.id, office.id);
      if (!existing) {
        res.status(404).json({ error: 'Atendimento não encontrado neste escritório.' });
        return;
      }

      const deleted = await deleteCaseForOffice(existing.id, office.id);
      if (!deleted) {
        res.status(404).json({ error: 'Falha ao excluir atendimento.' });
        return;
      }

      await appendAccessLog({
        officeId: office.id,
        userId: lawyer.id,
        userName: lawyer.name,
        action: 'Excluiu definitivamente os dados do cliente (LGPD)',
        targetType: 'lgpd',
        targetId: existing.id,
        targetLabel: existing.clientName,
      });

      res.json({ ok: true, deletedId: existing.id });
    })
  );

  // Express error middleware (handles Firestore IAM/permission errors cleanly)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    if (sendFirestoreErrorIfApplicable(err, res)) return;
    console.error('[JusTriagem Server Error]', err);
    res.status(500).json({ error: 'Erro interno temporário no servidor. Tente novamente.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    const indexHtmlPath = path.join(distPath, 'index.html');
    const baseIndexHtml = fs.readFileSync(indexHtmlPath, 'utf8');

    const renderLegalHtml = (params: {
      title: string;
      description: string;
      noscriptHtml: string;
    }) =>
      baseIndexHtml
        .replace(/<title>[\s\S]*?<\/title>/, `<title>${params.title}</title>`)
        .replace(
          /<meta\s+name="description"\s+content="[^"]*"\s*\/>/,
          `<meta name="description" content="${params.description}" />`
        )
        .replace(
          /<meta\s+property="og:title"\s+content="[^"]*"\s*\/>/,
          `<meta property="og:title" content="${params.title}" />`
        )
        .replace(
          /<meta\s+property="og:description"\s+content="[^"]*"\s*\/>/,
          `<meta property="og:description" content="${params.description}" />`
        )
        .replace('<div id="root"></div>', `<div id="root"></div>${params.noscriptHtml}`);

    const privacyHtml = renderLegalHtml({
      title: 'Política de Privacidade — JusTriagem',
      description:
        'Política de Privacidade e LGPD do JusTriagem (AVATIX). Dados coletados via Google Sign-In, relatos do escritório, pagamento Asaas, criptografia AES-256-GCM e direitos do titular.',
      noscriptHtml:
        '<noscript><main><h1>Política de Privacidade e Proteção de Dados (LGPD) — JusTriagem</h1><p>Controlador: AVATIX (comercial@avatix.com.br). Vigência: 28/12/2026.</p><p>Coletamos dados de login Google, dados do escritório e equipe, relatos/documentos inseridos pelo escritório e dados de cobrança Asaas. Relatos são criptografados com AES-256-GCM e isolados por escritório (officeId). Serviços utilizados: Google/Firebase (Firestore southamerica-east1), Asaas e IA no servidor (Gemini). Direitos LGPD, exportação e exclusão: comercial@avatix.com.br.</p><p><a href="/">Voltar ao início</a> · <a href="/termos">Termos de Uso</a></p></main></noscript>',
    });

    const termsHtml = renderLegalHtml({
      title: 'Termos de Uso — JusTriagem',
      description:
        'Termos de Uso do JusTriagem (AVATIX). Demonstração gratuita de 1 atendimento, licença definitiva R$ 400 pagamento único sem mensalidade, reembolso legal e revisão obrigatória pelo advogado.',
      noscriptHtml:
        '<noscript><main><h1>Termos de Uso — JusTriagem (AVATIX)</h1><p>Responsável: AVATIX (comercial@avatix.com.br). Vigência: 28/12/2026.</p><p>Serviço de triagem jurídica para escritórios de 1 a 5 pessoas. Demonstração gratuita com 1 atendimento; licença definitiva por pagamento único de R$ 400,00 sem mensalidade via Asaas. Reembolso integral em até 7 dias corridos (art. 49 do CDC). A revisão do advogado é obrigatória; a IA nunca calcula prazos processuais nem substitui o advogado.</p><p><a href="/">Voltar ao início</a> · <a href="/privacidade">Política de Privacidade</a></p></main></noscript>',
    });

    app.use(express.static(distPath));
    app.get(['/privacidade', '/privacidade/'], (_req, res) => {
      res.type('html').send(privacyHtml);
    });
    app.get(['/termos', '/termos/'], (_req, res) => {
      res.type('html').send(termsHtml);
    });
    app.get('*', (_req, res) => {
      res.sendFile(indexHtmlPath);
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    const cfg = getFirestoreConfigSummary();
    console.log(
      `JusTriagem server listening on http://0.0.0.0:${port} (Firestore: ${cfg.projectId}/${cfg.region})`
    );
  });
}

startServer();
