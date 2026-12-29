export type LegalArea =
  | 'Direito Trabalhista'
  | 'Direito do Consumidor'
  | 'Direito de Família'
  | 'Direito Cível'
  | 'Direito Previdenciário'
  | 'A confirmar';

export type CaseStatus =
  | 'aguardando_revisao'
  | 'revisado'
  | 'proposta_enviada'
  | 'pago';

export type InputMode = 'texto' | 'audio';

export type UrgencyLevel = 'alta' | 'media' | 'normal';

export type OfficeAccountStatus = 'demo' | 'ativo' | 'bloqueado';

export type PaymentOrderStatus = 'nenhum' | 'pendente' | 'pago' | 'falhou';

export type AsaasEnvironment = 'sandbox' | 'production';

export type BillingLifecycleState =
  | 'pendente'
  | 'confirmado'
  | 'atrasado'
  | 'cancelado'
  | 'estornado'
  | 'chargeback'
  | 'falhou';

export type WebhookEventStatus =
  | 'received'
  | 'processed'
  | 'idempotent'
  | 'ignored'
  | 'rejected'
  | 'error';

export type OrderType = 'license' | 'audio_pack_60' | 'audio_pack_180' | 'quarterly_plan';

export interface Office {
  id: string;
  name: string;
  ownerEmail: string;
  ownerDocument: string; // CPF/CNPJ do escritório para cobrança Asaas
  planLabel: string;
  status: OfficeAccountStatus;
  statusReason: string;
  demoCaseLimit: number; // 1 in demo, Infinity / -1 when active
  memberCount: number;
  city: string;
  pixKey: string;
  pixKeyType: 'CNPJ' | 'CPF' | 'E-mail' | 'Aleatória';
  pixBeneficiary: string;
  createdAt: string;
  lastAccessAt: string;
  paymentStatus: PaymentOrderStatus;
  paidAt: string | null;
  receiptCode: string | null;
  usagePeriod?: string; // YYYY-MM (America/Sao_Paulo)
  monthlyAudioSecondsUsed?: number;
  monthlyBackupsUsed?: number;
  extraAudioSecondsBalance?: number; // non-expiring avulso balance
  maintenanceExpiresAt?: string | null; // ISO expiry for optional quarterly maintenance
}

export interface OfficeUsageSummary {
  usagePeriod: string;
  audioIncludedSeconds: number;
  audioBaseSeconds: number;
  audioMaintenanceBonusSeconds: number;
  audioMonthlyUsedSeconds: number;
  audioMonthlyRemainingSeconds: number;
  audioExtraBalanceSeconds: number;
  audioTotalRemainingSeconds: number;
  backupsLimit: number;
  backupsBaseLimit: number;
  backupsMaintenanceBonus: number;
  backupsUsed: number;
  backupsRemaining: number;
  maintenanceActive: boolean;
  maintenanceExpiresAt: string | null;
  isDemoMode: boolean;
}

export interface LawyerProfile {
  id: string;
  officeId: string;
  name: string;
  oab: string;
  email: string;
  role: 'Titular' | 'Associado(a)' | 'SuperAdmin';
  twoFactorEnabled: boolean;
  active: boolean;
  authProvider?: 'google' | 'password' | 'demo';
  googleUid?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface ClientConsent {
  granted: boolean;
  grantedAt: string;
  channel: 'Presencial' | 'WhatsApp' | 'Formulário Web' | 'Telefone';
  purposeSummary: string;
  recordedBy: string;
  termVersion: string;
  termDate: string;
}

export interface ConsentRecord {
  id: string;
  officeId: string;
  caseId: string;
  clientName: string;
  granted: boolean;
  grantedAt: string;
  channel: 'Presencial' | 'WhatsApp' | 'Formulário Web' | 'Telefone';
  purposeSummary: string;
  recordedBy: string;
  termVersion: string;
  termDate: string;
}

export interface BackupExportSummary {
  id: string;
  createdAt: string;
  triggeredBy: string;
  counts: {
    offices: number;
    users: number;
    cases: number;
    deadlines: number;
    feeProposals: number;
    accessLogs: number;
    payments: number;
    consentRecords: number;
    adminLogs: number;
  };
}

export interface IntakeFact {
  id: string;
  description: string;
  status: 'confirmado_relato' | 'a_confirmar';
}

export interface AiSuggestionItem {
  id: string;
  text: string;
  category: 'prova_sugerida' | 'duvida_a_confirmar' | 'documento_sugerido';
}

export interface MissingInfoItem {
  id: string;
  label: string;
  status: 'a_confirmar' | 'resolvido';
}

export interface RequiredDocumentItem {
  id: string;
  name: string;
  received: boolean;
  fromNarrative: boolean; // true = citado pelo cliente; false = sugestão a confirmar
}

export interface CaseAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
  uploadedBy: string;
  dataBase64: string;
}

export interface IntakeSheet {
  area: LegalArea;
  urgencyLevel: UrgencyLevel;
  summary: string;
  facts: IntakeFact[];
  aiSuggestions: AiSuggestionItem[];
  urgencyPoints: string[];
  missingInfo: MissingInfoItem[];
  requiredDocuments: RequiredDocumentItem[];
  aiModelUsed: string | null;
  generatedAt: string | null;
}

export interface ReviewChecklist {
  factsChecked: boolean;
  uncertaintiesHandled: boolean;
  docsChecked: boolean;
}

export interface LawyerReview {
  reviewed: boolean;
  reviewedAt: string | null;
  reviewedBy: string | null;
  reviewerOab: string | null;
  notes: string;
  checklist: ReviewChecklist;
}

export interface ConfirmedDeadline {
  id: string;
  caseId: string;
  officeId: string;
  title: string;
  dueDate: string;
  deadlineType: 'processual' | 'interno';
  assignedToId: string;
  assignedToName: string;
  emailNotify: boolean;
  sourceNote: string;
  confirmedBy: string;
  confirmedAt: string;
  completed: boolean;
  alertsAck: {
    days7: boolean;
    days3: boolean;
    days1: boolean;
  };
}

export interface FeeProposal {
  id: string;
  caseId: string;
  officeId: string;
  amountCents: number;
  paymentTerms: string;
  scopeSummary: string;
  validUntil: string;
  pixPayload: string;
  status: 'rascunho' | 'enviada' | 'paga';
  createdAt: string;
  paidAt: string | null;
  paymentNote: string | null;
  registeredBy: string | null;
}

export interface LegalCase {
  id: string;
  officeId: string;
  clientName: string;
  clientPhone: string;
  clientEmail: string;
  clientDocumentMasked: string;
  consent: ClientConsent;
  inputMode: InputMode;
  originalNarrative: string;
  audioFileName: string | null;
  transcriptText: string | null;
  intakeSheet: IntakeSheet;
  attachments: CaseAttachment[];
  review: LawyerReview;
  status: CaseStatus;
  createdAt: string;
  updatedAt: string;
  encryptionTag: string;
}

export interface AccessLogEntry {
  id: string;
  officeId: string;
  userId: string;
  userName: string;
  action: string;
  targetType: 'case' | 'auth' | 'deadline' | 'fee' | 'lgpd' | 'team' | 'billing';
  targetId: string;
  targetLabel: string;
  timestamp: string;
}

export interface PurchaseOrder {
  id: string;
  officeId: string;
  officeName: string;
  ownerEmail: string;
  asaasCustomerId: string | null;
  asaasPaymentId: string;
  checkoutUrl: string | null;
  pixQrCodeBase64: string | null;
  pixCopyPaste: string | null;
  amountCents: number;
  status: 'pendente' | 'pago' | 'falhou';
  createdAt: string;
  paidAt: string | null;
  receiptCode: string | null;
  processedEventIds: string[];
  confirmationEmailSentAt: string | null;
  orderType?: OrderType; // omitted in legacy license orders => treated as 'license'
  description?: string;
  creditAudioSeconds?: number;
  externalReference?: string; // JUSTRIAGEM|ID_INTERNO
  environment?: AsaasEnvironment;
  integrationSource?: 'avatix_pay' | 'legacy';
  asaasSubscriptionId?: string | null;
  billingLifecycleState?: BillingLifecycleState;
  lastEventAt?: string | null;
  lastVerifiedAt?: string | null;
  refundedAt?: string | null;
  chargebackAt?: string | null;
  lifecycleNote?: string | null;
}

export interface IntegrationEnvPublicView {
  environment: AsaasEnvironment;
  appCode: string;
  apiKeyConfigured: boolean;
  apiKeyMasked: string | null;
  webhookTokenConfigured: boolean;
  webhookTokenMasked: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
  lastConnectionTestAt: string | null;
  lastConnectionTestOk: boolean | null;
  lastConnectionTestMessage: string | null;
  lastWebhookReceivedAt: string | null;
}

export interface WebhookEventPublicView {
  id: string;
  eventId: string;
  eventType: string;
  environment: AsaasEnvironment;
  appCode: string | null;
  paymentId: string | null;
  subscriptionId: string | null;
  externalReference: string | null;
  processingStatus: WebhookEventStatus;
  outcomeMessage: string;
  receivedAt: string;
  processedAt: string | null;
  isTest: boolean;
}

export interface AvatixPayAdminConfigResponse {
  activeEnvironment: AsaasEnvironment;
  encryptionKeyConfigured: boolean;
  encryptionKeySource: 'AVATIX_PAY_ENCRYPTION_KEY' | 'DATA_ENCRYPTION_KEY' | 'ephemeral';
  webhookUrl: string;
  legacyEnvConfigured: boolean;
  environments: Record<AsaasEnvironment, IntegrationEnvPublicView>;
  recentEvents: WebhookEventPublicView[];
}

export interface SubscriptionRecord {
  id: string;
  officeId: string;
  orderId: string | null;
  externalReference: string;
  environment: AsaasEnvironment;
  status: string;
  valueCents: number;
  cycle: string;
  lastEventId: string | null;
  lastEventAt: string | null;
  updatedAt: string;
}

export interface AdminOfficeMetadata {
  id: string;
  name: string;
  ownerEmail: string;
  status: OfficeAccountStatus;
  statusReason: string;
  createdAt: string;
  lastAccessAt: string;
  casesCount: number;
  paymentStatus: PaymentOrderStatus;
  paidAt: string | null;
  receiptCode: string | null;
}

export interface AdminActionLog {
  id: string;
  adminEmail: string;
  officeId: string;
  officeName: string;
  action: string;
  reason: string;
  timestamp: string;
}

export interface AuthSessionResponse {
  token: string;
  user: LawyerProfile;
  office: Office | null;
  isDemoMode: boolean;
  isAdmin: boolean;
  officeMembers: LawyerProfile[];
}

export const PRODUCT_PRICE_CENTS = 40000;

export const BASE_MONTHLY_AUDIO_MINUTES = 30;
export const DEMO_AUDIO_MINUTES = 10;
export const BASE_MONTHLY_BACKUPS = 2;
export const MAINTENANCE_EXTRA_AUDIO_MINUTES = 120;
export const MAINTENANCE_EXTRA_BACKUPS = 4;
export const MAINTENANCE_DURATION_DAYS = 90;

export interface AddonPackageDefinition {
  id: Exclude<OrderType, 'license'>;
  name: string;
  shortLabel: string;
  description: string;
  amountCents: number;
  creditAudioMinutes?: number;
  durationDays?: number;
  extraMonthlyAudioMinutes?: number;
  extraMonthlyBackups?: number;
}

export const ADDON_PACKAGES: Record<Exclude<OrderType, 'license'>, AddonPackageDefinition> = {
  audio_pack_60: {
    id: 'audio_pack_60',
    name: 'Pacote Extra +60 min de áudio',
    shortLabel: '+60 min de áudio',
    description: 'JusTriagem — Pacote Extra +60 min de transcrição de áudio (não expira)',
    amountCents: 2900,
    creditAudioMinutes: 60,
  },
  audio_pack_180: {
    id: 'audio_pack_180',
    name: 'Pacote Extra +180 min de áudio',
    shortLabel: '+180 min de áudio',
    description: 'JusTriagem — Pacote Extra +180 min de transcrição de áudio (não expira)',
    amountCents: 6900,
    creditAudioMinutes: 180,
  },
  quarterly_plan: {
    id: 'quarterly_plan',
    name: 'Manutenção & Expansão Trimestral',
    shortLabel: 'Trimestral (+120 min/mês e +4 backups/mês)',
    description:
      'JusTriagem — Manutenção & Expansão Trimestral (90 dias: +120 min/mês de áudio e +4 backups/mês)',
    amountCents: 5000,
    durationDays: MAINTENANCE_DURATION_DAYS,
    extraMonthlyAudioMinutes: MAINTENANCE_EXTRA_AUDIO_MINUTES,
    extraMonthlyBackups: MAINTENANCE_EXTRA_BACKUPS,
  },
};

export const LGPD_TERM_CURRENT = {
  version: 'v1.2',
  date: '2026-12-01',
  purposeDefault: 'Triagem jurídica inicial, análise de relato, gestão de prazos e proposta de honorários.',
  fullText: `TERMO DE CONSENTIMENTO PARA TRATAMENTO DE DADOS PESSOAIS (LGPD - Lei nº 13.709/2018)
Versão v1.2 — Vigência: 01/12/2026

1. Finalidade: Os dados cadastrais, relatos em texto ou áudio e documentos anexados serão tratados exclusivamente para triagem jurídica preliminar, análise de viabilidade pelo(a) advogado(a) responsável, organização de documentos, agenda de prazos e eventual elaboração de proposta de honorários.
2. Sigilo e Segurança: O conteúdo é restrito aos profissionais autorizados do escritório responsável, protegido com criptografia em trânsito e em repouso e registro de acessos.
3. Limites da Automação: Ferramentas de apoio à transcrição e organização nunca substituem a revisão humana do(a) advogado(a) nem calculam ou confirmam prazos processuais.
4. Direitos do Titular: O cliente poderá solicitar a qualquer momento a confirmação do tratamento, a exportação integral de seus dados ou a exclusão definitiva dos registros vinculados ao atendimento, observadas as obrigações legais aplicáveis.`,
};
