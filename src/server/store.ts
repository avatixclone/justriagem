import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  AccessLogEntry,
  AdminActionLog,
  AdminOfficeMetadata,
  ConfirmedDeadline,
  FeeProposal,
  LawyerProfile,
  LegalCase,
  Office,
  OfficeAccountStatus,
  PurchaseOrder,
} from '../types.ts';
import { LGPD_TERM_CURRENT, PRODUCT_PRICE_CENTS } from '../types.ts';
import { buildPixPayload } from '../utils/pix.ts';
import { buildOtpAuthUri, generateTotpSecret, verifyTotpCode } from './totp.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_FILE = path.join(DATA_DIR, 'justriagem-store.json');
const KEY_FILE = path.join(DATA_DIR, '.local-enc-key');

export const ADMIN_EMAIL = 'comercial@avatix.com.br';

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

function resolveEncryptionKey(): Buffer {
  if (process.env.DATA_ENCRYPTION_KEY && process.env.DATA_ENCRYPTION_KEY.trim()) {
    return crypto.createHash('sha256').update(process.env.DATA_ENCRYPTION_KEY).digest();
  }
  ensureDataDir();
  if (fs.existsSync(KEY_FILE)) {
    const hex = fs.readFileSync(KEY_FILE, 'utf8').trim();
    if (/^[0-9a-f]{64}$/i.test(hex)) {
      return Buffer.from(hex, 'hex');
    }
  }
  const fresh = crypto.randomBytes(32);
  fs.writeFileSync(KEY_FILE, fresh.toString('hex'), { mode: 0o600 });
  return fresh;
}

const RAW_ENC_KEY = resolveEncryptionKey();

interface EncryptedBlob {
  iv: string;
  tag: string;
  cipherText: string;
}

function encryptText(plain: string): EncryptedBlob {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', RAW_ENC_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    cipherText: encrypted.toString('base64'),
  };
}

function decryptText(blob: EncryptedBlob): string {
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    RAW_ENC_KEY,
    Buffer.from(blob.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(blob.tag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(blob.cipherText, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

interface StoredLegalCase {
  meta: Omit<LegalCase, 'originalNarrative' | 'transcriptText'>;
  encryptedNarrative: EncryptedBlob;
  encryptedTranscript: EncryptedBlob | null;
}

interface StoredLawyerCredential {
  profile: LawyerProfile;
  passwordSalt: string;
  passwordHashHex: string;
  totpSecretEnc: EncryptedBlob;
  passwordClaimed: boolean;
}

export interface SessionRecord {
  token: string;
  userId: string;
  officeId: string;
  isDemoMode: boolean;
  isAdmin: boolean;
  createdAt: string;
  twoFactorVerified: boolean;
}

interface PendingTwoFactorChallenge {
  challengeId: string;
  userId: string;
  officeId: string;
  isAdmin: boolean;
  expiresAt: number;
}

interface PendingRegistration {
  registrationId: string;
  officeName: string;
  lawyerName: string;
  oab: string;
  email: string;
  ownerDocument: string;
  passwordSalt: string;
  passwordHashHex: string;
  totpSecret: string;
  intendedFlow: 'demo' | 'purchase';
  expiresAt: number;
}

interface PendingPasswordReset {
  email: string;
  code: string;
  expiresAt: number;
}

interface PersistedSnapshot {
  version: number;
  offices: Office[];
  lawyers: StoredLawyerCredential[];
  cases: StoredLegalCase[];
  deadlines: ConfirmedDeadline[];
  feeProposals: FeeProposal[];
  accessLogs: AccessLogEntry[];
  purchaseOrders: PurchaseOrder[];
  adminLogs: AdminActionLog[];
  sessions: SessionRecord[];
}

function relativeIsoDate(daysFromToday: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  return d.toISOString().slice(0, 10);
}

function minutesAgoIso(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

function hashPassword(password: string, salt?: string): { salt: string; hashHex: string } {
  const useSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, useSalt, 64).toString('hex');
  return { salt: useSalt, hashHex: hash };
}

function checkPassword(password: string, salt: string, expectedHex: string): boolean {
  if (!salt || !expectedHex) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

const officesMap = new Map<string, Office>();
const lawyerCredentials = new Map<string, StoredLawyerCredential>();
const storedCases = new Map<string, StoredLegalCase>();
const deadlines = new Map<string, ConfirmedDeadline>();
const feeProposals = new Map<string, FeeProposal>();
const accessLogs: AccessLogEntry[] = [];
const purchaseOrders = new Map<string, PurchaseOrder>();
const adminLogs: AdminActionLog[] = [];
const activeSessions = new Map<string, SessionRecord>();

const pendingChallenges = new Map<string, PendingTwoFactorChallenge>();
const pendingRegistrations = new Map<string, PendingRegistration>();
const pendingResets = new Map<string, PendingPasswordReset>();

function persistToDisk(): void {
  ensureDataDir();
  const snapshot: PersistedSnapshot = {
    version: 3,
    offices: Array.from(officesMap.values()),
    lawyers: Array.from(lawyerCredentials.values()),
    cases: Array.from(storedCases.values()),
    deadlines: Array.from(deadlines.values()),
    feeProposals: Array.from(feeProposals.values()),
    accessLogs,
    purchaseOrders: Array.from(purchaseOrders.values()),
    adminLogs,
    sessions: Array.from(activeSessions.values()),
  };
  const tmpFile = `${STORE_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(snapshot, null, 2), { mode: 0o600 });
  fs.renameSync(tmpFile, STORE_FILE);
}

function seedInitialData(): void {
  officesMap.clear();
  lawyerCredentials.clear();
  storedCases.clear();
  deadlines.clear();
  feeProposals.clear();
  accessLogs.length = 0;
  purchaseOrders.clear();
  adminLogs.length = 0;
  activeSessions.clear();

  const demoOffice1: Office = {
    id: 'office-silva-rocha',
    name: 'Silva & Rocha Advogados (Fictício)',
    ownerEmail: 'beatriz@silvarocha.ficticio.br',
    ownerDocument: '00.000.000/0001-99',
    planLabel: 'Demonstração gratuita',
    status: 'demo',
    statusReason: 'Ambiente de demonstração com dados fictícios',
    demoCaseLimit: 1,
    memberCount: 2,
    city: 'Campinas',
    pixKey: '00.000.000/0001-99',
    pixKeyType: 'CNPJ',
    pixBeneficiary: 'SILVA ROCHA ADVOGADOS',
    createdAt: minutesAgoIso(2400),
    lastAccessAt: minutesAgoIso(60),
    paymentStatus: 'nenhum',
    paidAt: null,
    receiptCode: null,
  };

  const isolatedOffice2: Office = {
    id: 'office-camila-nogueira',
    name: 'Dra. Camila Nogueira — Autônoma (Fictício)',
    ownerEmail: 'camila@nogueira.ficticio.br',
    ownerDocument: '000.000.000-00',
    planLabel: 'Escritório fictício (isolamento)',
    status: 'ativo',
    statusReason: 'Exemplo fictício para teste de isolamento entre escritórios',
    demoCaseLimit: -1,
    memberCount: 1,
    city: 'Belo Horizonte',
    pixKey: 'camila.ficticio@exemplo.com.br',
    pixKeyType: 'E-mail',
    pixBeneficiary: 'CAMILA NOGUEIRA ADV',
    createdAt: minutesAgoIso(5000),
    lastAccessAt: minutesAgoIso(180),
    paymentStatus: 'nenhum',
    paidAt: null,
    receiptCode: null,
  };

  officesMap.set(demoOffice1.id, demoOffice1);
  officesMap.set(isolatedOffice2.id, isolatedOffice2);

  // Admin AVATIX credential (bootstrap via process.env.ADMIN_BOOTSTRAP_PASSWORD or first-run claim UI)
  const adminBootstrapPass = process.env.ADMIN_BOOTSTRAP_PASSWORD?.trim();
  const adminPass = adminBootstrapPass ? hashPassword(adminBootstrapPass) : { salt: '', hashHex: '' };
  lawyerCredentials.set('admin-elizandro', {
    profile: {
      id: 'admin-elizandro',
      officeId: 'avatix-admin',
      name: 'Elizandro (AVATIX)',
      oab: 'Admin SaaS',
      email: ADMIN_EMAIL,
      role: 'SuperAdmin',
      twoFactorEnabled: true,
      active: true,
    },
    passwordSalt: adminPass.salt,
    passwordHashHex: adminPass.hashHex,
    totpSecretEnc: encryptText(generateTotpSecret()),
    passwordClaimed: Boolean(adminBootstrapPass),
  });

  const seededLawyers: LawyerProfile[] = [
    {
      id: 'lawyer-beatriz',
      officeId: demoOffice1.id,
      name: 'Dra. Beatriz Silva',
      oab: 'OAB/SP 999.104 (Fictício)',
      email: 'beatriz@silvarocha.ficticio.br',
      role: 'Titular',
      twoFactorEnabled: true,
      active: true,
    },
    {
      id: 'lawyer-lucas',
      officeId: demoOffice1.id,
      name: 'Dr. Lucas Rocha',
      oab: 'OAB/SP 999.218 (Fictício)',
      email: 'lucas@silvarocha.ficticio.br',
      role: 'Associado(a)',
      twoFactorEnabled: true,
      active: true,
    },
    {
      id: 'lawyer-camila',
      officeId: isolatedOffice2.id,
      name: 'Dra. Camila Nogueira',
      oab: 'OAB/MG 998.412 (Fictício)',
      email: 'camila@nogueira.ficticio.br',
      role: 'Titular',
      twoFactorEnabled: true,
      active: true,
    },
  ];

  for (const profile of seededLawyers) {
    // Non-demo accounts do not use hardcoded passwords; seeded demo accounts only accessible via explicit demo sandbox
    const demoInternalSecret = crypto.randomBytes(24).toString('hex');
    const { salt, hashHex } = hashPassword(demoInternalSecret);
    lawyerCredentials.set(profile.id, {
      profile,
      passwordSalt: salt,
      passwordHashHex: hashHex,
      totpSecretEnc: encryptText(generateTotpSecret()),
      passwordClaimed: true,
    });
  }

  // 1 fictional case in demo office (within 1-case demo allowance OR ready for testing!)
  // Wait: let's keep demoOffice1 with 1 fictional case so quick-demo shows how a full case looks,
  // while visitors who click "Testar grátis" register their own fresh office with 0 cases and can create 1 full case!
  const case1Narrative =
    'Doutora, fui mandado embora ontem da Transportadora Horizonte Express sem justa causa depois de 4 anos trabalhando como motorista. Eles falaram que vão pagar o acerto só mês que vem parcelado em 3 vezes e não querem dar a guia do seguro-desemprego agora. O RH marcou uma reunião para assinar uns papéis na sexta-feira agora e estou com medo de assinar errado.';

  const case1: LegalCase = {
    id: 'caso-ficticio-101',
    officeId: demoOffice1.id,
    clientName: 'Marcos Vinícius Ferreira (Fictício)',
    clientPhone: '(19) 99999-0101',
    clientEmail: 'marcos.ferreira@exemplo.ficticio.br',
    clientDocumentMasked: '***.412.888-**',
    consent: {
      granted: true,
      grantedAt: minutesAgoIso(95),
      channel: 'WhatsApp',
      purposeSummary: LGPD_TERM_CURRENT.purposeDefault,
      recordedBy: 'Dra. Beatriz Silva',
      termVersion: LGPD_TERM_CURRENT.version,
      termDate: LGPD_TERM_CURRENT.date,
    },
    inputMode: 'audio',
    originalNarrative: case1Narrative,
    audioFileName: 'relato_marcos_whatsapp.ogg',
    transcriptText: case1Narrative,
    intakeSheet: {
      area: 'Direito Trabalhista',
      urgencyLevel: 'alta',
      summary:
        'Ex-motorista relata dispensa sem justa causa após 4 anos, proposta de parcelamento rescisório, retenção de guias e reunião marcada pelo RH para sexta-feira.',
      facts: [
        {
          id: 'f-101-1',
          description:
            'Cliente relatou dispensa sem justa causa comunicada na véspera pela Transportadora Horizonte Express (Fictício).',
          status: 'confirmado_relato',
        },
        {
          id: 'f-101-2',
          description:
            'Cliente informou aproximadamente 4 anos de trabalho como motorista.',
          status: 'a_confirmar',
        },
        {
          id: 'f-101-3',
          description:
            'Cliente disse que a empresa propôs pagar o acerto no mês seguinte em 3 parcelas e marcou reunião de assinatura na sexta-feira.',
          status: 'confirmado_relato',
        },
      ],
      aiSuggestions: [
        {
          id: 's-101-1',
          text: 'Verificar se o cliente possui CTPS digital e comunicado de dispensa para conferir datas exatas (sugestão a confirmar).',
          category: 'documento_sugerido',
        },
        {
          id: 's-101-2',
          text: 'Confirmar se havia registro de jornada ou horas extras pendentes não mencionadas em detalhe (sugestão a confirmar).',
          category: 'duvida_a_confirmar',
        },
      ],
      urgencyPoints: [
        'Cliente mencionou reunião marcada pelo RH para sexta-feira para assinatura de papéis.',
      ],
      missingInfo: [
        {
          id: 'm-101-1',
          label: 'Data exata de admissão e dispensa (a confirmar)',
          status: 'a_confirmar',
        },
        {
          id: 'm-101-2',
          label: 'Horário e objeto exato da reunião de sexta-feira no RH (a confirmar)',
          status: 'a_confirmar',
        },
      ],
      requiredDocuments: [
        {
          id: 'd-101-1',
          name: 'Guia do seguro-desemprego (mencionada no relato)',
          received: false,
          fromNarrative: true,
        },
        {
          id: 'd-101-2',
          name: 'CTPS digital e comunicado de dispensa (sugestão a confirmar)',
          received: false,
          fromNarrative: false,
        },
      ],
      aiModelUsed: 'gemini-helium',
      generatedAt: minutesAgoIso(92),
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
    createdAt: minutesAgoIso(95),
    updatedAt: minutesAgoIso(92),
    encryptionTag: 'AES-256-GCM',
  };

  const case4Narrative =
    'Recebi uma notificação extrajudicial do condomínio cobrando multa de barulho de uma data em que eu estava viajando.';

  const case4: LegalCase = {
    id: 'caso-ficticio-201',
    officeId: isolatedOffice2.id,
    clientName: 'Rafael Tavares Duarte (Fictício)',
    clientPhone: '(31) 99999-0404',
    clientEmail: 'rafael.duarte@exemplo.ficticio.br',
    clientDocumentMasked: '***.118.540-**',
    consent: {
      granted: true,
      grantedAt: minutesAgoIso(240),
      channel: 'WhatsApp',
      purposeSummary: LGPD_TERM_CURRENT.purposeDefault,
      recordedBy: 'Dra. Camila Nogueira',
      termVersion: LGPD_TERM_CURRENT.version,
      termDate: LGPD_TERM_CURRENT.date,
    },
    inputMode: 'texto',
    originalNarrative: case4Narrative,
    audioFileName: null,
    transcriptText: null,
    intakeSheet: {
      area: 'Direito Cível',
      urgencyLevel: 'media',
      summary:
        'Cliente recebeu notificação extrajudicial condominial por suposto barulho em data na qual afirma estar viajando.',
      facts: [
        {
          id: 'f-201-1',
          description: 'Cliente informou ter recebido notificação extrajudicial do condomínio cobrando multa de barulho.',
          status: 'confirmado_relato',
        },
      ],
      aiSuggestions: [
        {
          id: 's-201-1',
          text: 'Solicitar cópia da notificação e eventual comprovante de viagem para conferência da data (sugestão a confirmar).',
          category: 'prova_sugerida',
        },
      ],
      urgencyPoints: [],
      missingInfo: [
        {
          id: 'm-201-1',
          label: 'Data da suposta infração e conteúdo integral da notificação (a confirmar)',
          status: 'a_confirmar',
        },
      ],
      requiredDocuments: [
        {
          id: 'd-201-1',
          name: 'Notificação extrajudicial recebida (mencionada no relato)',
          received: false,
          fromNarrative: true,
        },
      ],
      aiModelUsed: 'gemini-helium',
      generatedAt: minutesAgoIso(235),
    },
    attachments: [],
    review: {
      reviewed: true,
      reviewedAt: minutesAgoIso(200),
      reviewedBy: 'Dra. Camila Nogueira',
      reviewerOab: 'OAB/MG 998.412 (Fictício)',
      notes: 'Caso isolado do escritório autônomo.',
      checklist: {
        factsChecked: true,
        uncertaintiesHandled: true,
        docsChecked: true,
      },
    },
    status: 'revisado',
    createdAt: minutesAgoIso(240),
    updatedAt: minutesAgoIso(200),
    encryptionTag: 'AES-256-GCM',
  };

  for (const c of [case1, case4]) {
    const { originalNarrative, transcriptText, ...meta } = c;
    storedCases.set(c.id, {
      meta,
      encryptedNarrative: encryptText(originalNarrative),
      encryptedTranscript: transcriptText !== null ? encryptText(transcriptText) : null,
    });
  }

  deadlines.set('prazo-101-1', {
    id: 'prazo-101-1',
    caseId: case1.id,
    officeId: demoOffice1.id,
    title: 'Orientação prévia antes da reunião no RH (confirmado pelo advogado)',
    dueDate: relativeIsoDate(2),
    deadlineType: 'interno',
    assignedToId: 'lawyer-beatriz',
    assignedToName: 'Dra. Beatriz Silva',
    emailNotify: true,
    sourceNote: 'Data informada pelo cliente — confirmada pela advogada',
    confirmedBy: 'Dra. Beatriz Silva',
    confirmedAt: minutesAgoIso(85),
    completed: false,
    alertsAck: { days7: true, days3: false, days1: false },
  });

  deadlines.set('prazo-201-1', {
    id: 'prazo-201-1',
    caseId: case4.id,
    officeId: isolatedOffice2.id,
    title: 'Entrega de defesa administrativa junto ao condomínio',
    dueDate: relativeIsoDate(3),
    deadlineType: 'interno',
    assignedToId: 'lawyer-camila',
    assignedToName: 'Dra. Camila Nogueira',
    emailNotify: true,
    sourceNote: 'Conferido na notificação — confirmado pela advogada',
    confirmedBy: 'Dra. Camila Nogueira',
    confirmedAt: minutesAgoIso(195),
    completed: false,
    alertsAck: { days7: true, days3: false, days1: false },
  });

  accessLogs.push({
    id: 'log-1',
    officeId: demoOffice1.id,
    userId: 'lawyer-beatriz',
    userName: 'Dra. Beatriz Silva',
    action: 'Cadastrou atendimento fictício de demonstração',
    targetType: 'case',
    targetId: case1.id,
    targetLabel: case1.clientName,
    timestamp: minutesAgoIso(95),
  });

  persistToDisk();
}

function loadFromDiskOrSeed(): void {
  ensureDataDir();
  if (!fs.existsSync(STORE_FILE)) {
    seedInitialData();
    return;
  }
  try {
    const raw = fs.readFileSync(STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as PersistedSnapshot;
    if (!parsed || parsed.version !== 3 || !Array.isArray(parsed.offices)) {
      seedInitialData();
      return;
    }

    officesMap.clear();
    for (const o of parsed.offices) officesMap.set(o.id, o);

    lawyerCredentials.clear();
    for (const l of parsed.lawyers) lawyerCredentials.set(l.profile.id, l);

    storedCases.clear();
    for (const c of parsed.cases) {
      decryptText(c.encryptedNarrative);
      storedCases.set(c.meta.id, c);
    }

    deadlines.clear();
    for (const d of parsed.deadlines) deadlines.set(d.id, d);

    feeProposals.clear();
    for (const p of parsed.feeProposals) feeProposals.set(p.id, p);

    accessLogs.length = 0;
    accessLogs.push(...(parsed.accessLogs ?? []));

    purchaseOrders.clear();
    for (const ord of parsed.purchaseOrders ?? []) purchaseOrders.set(ord.id, ord);

    adminLogs.length = 0;
    adminLogs.push(...(parsed.adminLogs ?? []));

    activeSessions.clear();
    for (const s of parsed.sessions ?? []) activeSessions.set(s.token, s);
  } catch {
    seedInitialData();
  }
}

export function resetDemoDataToDefault(): void {
  seedInitialData();
}

export function getOfficeById(officeId: string): Office | null {
  return officesMap.get(officeId) ?? null;
}

export function getLawyerById(lawyerId: string): LawyerProfile | null {
  return lawyerCredentials.get(lawyerId)?.profile ?? null;
}

export function getMembersByOffice(officeId: string): LawyerProfile[] {
  return Array.from(lawyerCredentials.values())
    .map((c) => c.profile)
    .filter((p) => p.officeId === officeId && p.role !== 'SuperAdmin');
}

export function saveCaseEncrypted(c: LegalCase): void {
  const { originalNarrative, transcriptText, ...meta } = c;
  storedCases.set(c.id, {
    meta,
    encryptedNarrative: encryptText(originalNarrative),
    encryptedTranscript: transcriptText !== null ? encryptText(transcriptText) : null,
  });
  persistToDisk();
}

export function decryptCase(stored: StoredLegalCase): LegalCase {
  return {
    ...stored.meta,
    attachments: stored.meta.attachments ?? [],
    intakeSheet: {
      ...stored.meta.intakeSheet,
      aiSuggestions: stored.meta.intakeSheet.aiSuggestions ?? [],
    },
    originalNarrative: decryptText(stored.encryptedNarrative),
    transcriptText: stored.encryptedTranscript ? decryptText(stored.encryptedTranscript) : null,
  };
}

export function getCasesByOffice(officeId: string): LegalCase[] {
  const result: LegalCase[] = [];
  for (const stored of storedCases.values()) {
    if (stored.meta.officeId === officeId) {
      result.push(decryptCase(stored));
    }
  }
  return result.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}

export function countCasesByOffice(officeId: string): number {
  let count = 0;
  for (const stored of storedCases.values()) {
    if (stored.meta.officeId === officeId) count++;
  }
  return count;
}

export function getCaseByIdForOffice(caseId: string, officeId: string): LegalCase | null {
  const stored = storedCases.get(caseId);
  if (!stored || stored.meta.officeId !== officeId) {
    return null;
  }
  return decryptCase(stored);
}

export function deleteCaseForOffice(caseId: string, officeId: string): boolean {
  const stored = storedCases.get(caseId);
  if (!stored || stored.meta.officeId !== officeId) {
    return false;
  }
  storedCases.delete(caseId);
  for (const [dlId, dl] of deadlines.entries()) {
    if (dl.caseId === caseId && dl.officeId === officeId) {
      deadlines.delete(dlId);
    }
  }
  for (const [propId, prop] of feeProposals.entries()) {
    if (prop.caseId === caseId && prop.officeId === officeId) {
      feeProposals.delete(propId);
    }
  }
  persistToDisk();
  return true;
}

export function getDeadlinesByOffice(officeId: string): ConfirmedDeadline[] {
  return Array.from(deadlines.values())
    .filter((d) => d.officeId === officeId)
    .sort((a, b) => (a.dueDate > b.dueDate ? 1 : -1));
}

export function saveDeadline(dl: ConfirmedDeadline): void {
  deadlines.set(dl.id, dl);
  persistToDisk();
}

export function getDeadlineForOffice(id: string, officeId: string): ConfirmedDeadline | null {
  const dl = deadlines.get(id);
  if (!dl || dl.officeId !== officeId) return null;
  return dl;
}

export function getProposalsByOffice(officeId: string): FeeProposal[] {
  return Array.from(feeProposals.values())
    .filter((p) => p.officeId === officeId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export function getProposalForOffice(id: string, officeId: string): FeeProposal | null {
  const p = feeProposals.get(id);
  if (!p || p.officeId !== officeId) return null;
  return p;
}

export function saveProposal(prop: FeeProposal): void {
  feeProposals.set(prop.id, prop);
  persistToDisk();
}

export function getAccessLogsByOffice(officeId: string): AccessLogEntry[] {
  return accessLogs
    .filter((l) => l.officeId === officeId)
    .sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1));
}

export function appendAccessLog(entry: Omit<AccessLogEntry, 'id' | 'timestamp'>): AccessLogEntry {
  const latest = accessLogs[0];
  if (
    latest &&
    latest.officeId === entry.officeId &&
    latest.userId === entry.userId &&
    latest.action === entry.action &&
    latest.targetId === entry.targetId &&
    Date.now() - new Date(latest.timestamp).getTime() < 10_000
  ) {
    return latest;
  }

  const full: AccessLogEntry = {
    ...entry,
    id: `log-${crypto.randomUUID().slice(0, 8)}`,
    timestamp: new Date().toISOString(),
  };
  accessLogs.unshift(full);
  persistToDisk();
  return full;
}

// ---------- Admin Bootstrap & Auth ----------

export function needsAdminBootstrap(): boolean {
  if (process.env.ADMIN_BOOTSTRAP_PASSWORD?.trim()) return false;
  const admin = lawyerCredentials.get('admin-elizandro');
  return Boolean(admin && !admin.passwordClaimed);
}

export function claimAdminBootstrap(password: string): {
  otpauthUri: string;
  totpSecret: string;
} | null {
  if (!needsAdminBootstrap()) return null;
  const admin = lawyerCredentials.get('admin-elizandro');
  if (!admin) return null;

  const { salt, hashHex } = hashPassword(password);
  const totpSecret = generateTotpSecret();
  admin.passwordSalt = salt;
  admin.passwordHashHex = hashHex;
  admin.totpSecretEnc = encryptText(totpSecret);
  admin.passwordClaimed = true;
  lawyerCredentials.set(admin.profile.id, admin);
  persistToDisk();

  return {
    otpauthUri: buildOtpAuthUri(admin.profile.email, totpSecret),
    totpSecret,
  };
}

// ---------- Visitor Free Demo / Purchase Registration with Real TOTP 2FA ----------

export function startOfficeRegistration(params: {
  officeName: string;
  lawyerName: string;
  oab: string;
  email: string;
  ownerDocument: string;
  password: string;
  intendedFlow: 'demo' | 'purchase';
}): { registrationId?: string; otpauthUri?: string; totpSecret?: string; error?: string } {
  const normalizedEmail = params.email.trim().toLowerCase();
  const duplicate = Array.from(lawyerCredentials.values()).find(
    (c) => c.profile.email.toLowerCase() === normalizedEmail
  );
  if (duplicate) {
    return { error: 'Já existe uma conta cadastrada com este e-mail.' };
  }

  const { salt, hashHex } = hashPassword(params.password);
  const totpSecret = generateTotpSecret();
  const registrationId = crypto.randomUUID();

  pendingRegistrations.set(registrationId, {
    registrationId,
    officeName: params.officeName.trim(),
    lawyerName: params.lawyerName.trim(),
    oab: params.oab.trim() || 'OAB a informar',
    email: normalizedEmail,
    ownerDocument: params.ownerDocument.trim(),
    passwordSalt: salt,
    passwordHashHex: hashHex,
    totpSecret,
    intendedFlow: params.intendedFlow,
    expiresAt: Date.now() + 15 * 60_000,
  });

  return {
    registrationId,
    otpauthUri: buildOtpAuthUri(normalizedEmail, totpSecret),
    totpSecret,
  };
}

export function completeOfficeRegistrationWithTotp(
  registrationId: string,
  totpCode: string
): {
  session?: SessionRecord;
  lawyer?: LawyerProfile;
  office?: Office;
  intendedFlow?: 'demo' | 'purchase';
  error?: string;
} {
  const pending = pendingRegistrations.get(registrationId);
  if (!pending || Date.now() > pending.expiresAt) {
    pendingRegistrations.delete(registrationId);
    return { error: 'Cadastro expirado. Reinicie o processo.' };
  }

  if (!verifyTotpCode(pending.totpSecret, totpCode)) {
    return { error: 'Código do autenticador inválido. Confira o relógio do celular e tente novamente.' };
  }

  pendingRegistrations.delete(registrationId);

  const now = new Date().toISOString();
  const officeId = `office-${crypto.randomUUID().slice(0, 8)}`;
  const lawyerId = `lawyer-${crypto.randomUUID().slice(0, 8)}`;

  const newOffice: Office = {
    id: officeId,
    name: pending.officeName,
    ownerEmail: pending.email,
    ownerDocument: pending.ownerDocument,
    planLabel: 'Demonstração gratuita',
    status: 'demo',
    statusReason: 'Cadastro gratuito (1 atendimento completo incluído)',
    demoCaseLimit: 1,
    memberCount: 1,
    city: 'Brasil',
    pixKey: pending.email,
    pixKeyType: 'E-mail',
    pixBeneficiary: pending.officeName.slice(0, 25),
    createdAt: now,
    lastAccessAt: now,
    paymentStatus: 'nenhum',
    paidAt: null,
    receiptCode: null,
  };

  const newLawyer: LawyerProfile = {
    id: lawyerId,
    officeId,
    name: pending.lawyerName,
    oab: pending.oab,
    email: pending.email,
    role: 'Titular',
    twoFactorEnabled: true,
    active: true,
  };

  officesMap.set(officeId, newOffice);
  lawyerCredentials.set(lawyerId, {
    profile: newLawyer,
    passwordSalt: pending.passwordSalt,
    passwordHashHex: pending.passwordHashHex,
    totpSecretEnc: encryptText(pending.totpSecret),
    passwordClaimed: true,
  });

  const token = crypto.randomBytes(32).toString('hex');
  const session: SessionRecord = {
    token,
    userId: lawyerId,
    officeId,
    isDemoMode: true,
    isAdmin: false,
    createdAt: now,
    twoFactorVerified: true,
  };
  activeSessions.set(token, session);

  appendAccessLog({
    officeId,
    userId: lawyerId,
    userName: newLawyer.name,
    action: 'Cadastrou escritório em demonstração gratuita com 2FA TOTP configurada',
    targetType: 'auth',
    targetId: officeId,
    targetLabel: newOffice.name,
  });

  persistToDisk();

  return {
    session,
    lawyer: newLawyer,
    office: newOffice,
    intendedFlow: pending.intendedFlow,
  };
}

// ---------- Standard Login (Real TOTP 2FA — NEVER exposes code on screen) ----------

export function authenticateByEmailAndPassword(
  email: string,
  password: string
): {
  challengeId?: string;
  lawyer?: LawyerProfile;
  office?: Office | null;
  isAdmin?: boolean;
  error?: string;
} {
  const normalizedEmail = email.trim().toLowerCase();
  const entry = Array.from(lawyerCredentials.values()).find(
    (item) => item.profile.email.toLowerCase() === normalizedEmail
  );
  if (!entry || !entry.profile.active) {
    return { error: 'E-mail ou senha inválidos, ou usuário desativado.' };
  }
  if (!entry.passwordClaimed) {
    return { error: 'A conta administrativa ainda não definiu senha inicial.' };
  }
  if (!checkPassword(password, entry.passwordSalt, entry.passwordHashHex)) {
    return { error: 'E-mail ou senha inválidos.' };
  }

  const isAdmin = entry.profile.role === 'SuperAdmin';
  let office: Office | null = null;
  if (!isAdmin) {
    office = getOfficeById(entry.profile.officeId);
    if (!office) {
      return { error: 'Escritório vinculado não encontrado.' };
    }
    if (office.status === 'bloqueado') {
      return {
        error: `Acesso do escritório bloqueado: ${office.statusReason || 'entre em contato com comercial@avatix.com.br'}.`,
      };
    }
  }

  const challengeId = crypto.randomUUID();
  pendingChallenges.set(challengeId, {
    challengeId,
    userId: entry.profile.id,
    officeId: entry.profile.officeId,
    isAdmin,
    expiresAt: Date.now() + 5 * 60_000,
  });

  return {
    challengeId,
    lawyer: entry.profile,
    office,
    isAdmin,
  };
}

export function verifyTwoFactorChallenge(
  challengeId: string,
  code: string
): {
  session?: SessionRecord;
  lawyer?: LawyerProfile;
  office?: Office | null;
  error?: string;
} {
  const challenge = pendingChallenges.get(challengeId);
  if (!challenge || Date.now() > challenge.expiresAt) {
    pendingChallenges.delete(challengeId);
    return { error: 'Sessão de verificação expirada. Faça login novamente.' };
  }

  const cred = lawyerCredentials.get(challenge.userId);
  if (!cred) {
    return { error: 'Usuário não encontrado.' };
  }

  const totpSecret = decryptText(cred.totpSecretEnc);
  if (!verifyTotpCode(totpSecret, code)) {
    return { error: 'Código 2FA inválido. Confira o aplicativo autenticador.' };
  }

  pendingChallenges.delete(challengeId);

  const office = challenge.isAdmin ? null : getOfficeById(challenge.officeId);
  if (office) {
    office.lastAccessAt = new Date().toISOString();
    officesMap.set(office.id, office);
  }

  const token = crypto.randomBytes(32).toString('hex');
  const session: SessionRecord = {
    token,
    userId: cred.profile.id,
    officeId: challenge.officeId,
    isDemoMode: office?.status === 'demo',
    isAdmin: challenge.isAdmin,
    createdAt: new Date().toISOString(),
    twoFactorVerified: true,
  };
  activeSessions.set(token, session);
  persistToDisk();

  return {
    session,
    lawyer: cred.profile,
    office,
  };
}

// Direct Sandbox Demo Entry (NO 2FA code displayed anywhere!)
export function createDirectDemoSession(): {
  session: SessionRecord;
  lawyer: LawyerProfile;
  office: Office;
} | null {
  const cred = lawyerCredentials.get('lawyer-beatriz');
  const office = getOfficeById('office-silva-rocha');
  if (!cred || !office) return null;

  office.lastAccessAt = new Date().toISOString();
  officesMap.set(office.id, office);

  const token = crypto.randomBytes(32).toString('hex');
  const session: SessionRecord = {
    token,
    userId: cred.profile.id,
    officeId: office.id,
    isDemoMode: true,
    isAdmin: false,
    createdAt: new Date().toISOString(),
    twoFactorVerified: true,
  };
  activeSessions.set(token, session);
  persistToDisk();

  return { session, lawyer: cred.profile, office };
}

export function requestPasswordReset(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  const entry = Array.from(lawyerCredentials.values()).find(
    (c) => c.profile.email.toLowerCase() === normalized && c.profile.active
  );
  if (!entry) return false;
  const code = String(crypto.randomInt(100000, 999999));
  pendingResets.set(normalized, {
    email: normalized,
    code,
    expiresAt: Date.now() + 10 * 60_000,
  });
  // Server log only — never returned in API response
  console.log(`[Recuperação de senha] Código gerado para ${normalized}: ${code}`);
  return true;
}

export function confirmPasswordReset(
  email: string,
  code: string,
  newPassword: string
): boolean {
  const normalized = email.trim().toLowerCase();
  const pending = pendingResets.get(normalized);
  if (!pending || Date.now() > pending.expiresAt) {
    pendingResets.delete(normalized);
    return false;
  }
  const cleanCode = code.trim();
  if (cleanCode.length !== pending.code.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(cleanCode), Buffer.from(pending.code))) {
    return false;
  }

  const cred = Array.from(lawyerCredentials.values()).find(
    (c) => c.profile.email.toLowerCase() === normalized
  );
  if (!cred) return false;

  const { salt, hashHex } = hashPassword(newPassword);
  cred.passwordSalt = salt;
  cred.passwordHashHex = hashHex;
  cred.passwordClaimed = true;
  lawyerCredentials.set(cred.profile.id, cred);
  pendingResets.delete(normalized);
  persistToDisk();

  if (cred.profile.role !== 'SuperAdmin') {
    appendAccessLog({
      officeId: cred.profile.officeId,
      userId: cred.profile.id,
      userName: cred.profile.name,
      action: 'Redefiniu a própria senha de acesso',
      targetType: 'auth',
      targetId: cred.profile.id,
      targetLabel: cred.profile.name,
    });
  }

  return true;
}

export function addTeamMemberToOffice(params: {
  officeId: string;
  name: string;
  oab: string;
  email: string;
  role: 'Titular' | 'Associado(a)';
  password: string;
}): { member?: LawyerProfile; otpauthUri?: string; totpSecret?: string; error?: string } {
  const currentMembers = getMembersByOffice(params.officeId);
  if (currentMembers.length >= 5) {
    return { error: 'Limite de 5 usuários por escritório atingido neste plano.' };
  }

  const normalizedEmail = params.email.trim().toLowerCase();
  const duplicate = Array.from(lawyerCredentials.values()).find(
    (c) => c.profile.email.toLowerCase() === normalizedEmail
  );
  if (duplicate) {
    return { error: 'Já existe um usuário cadastrado com este e-mail.' };
  }

  const profile: LawyerProfile = {
    id: `lawyer-${crypto.randomUUID().slice(0, 8)}`,
    officeId: params.officeId,
    name: params.name.trim(),
    oab: params.oab.trim() || 'OAB a informar',
    email: normalizedEmail,
    role: params.role,
    twoFactorEnabled: true,
    active: true,
  };
  const { salt, hashHex } = hashPassword(params.password);
  const totpSecret = generateTotpSecret();
  lawyerCredentials.set(profile.id, {
    profile,
    passwordSalt: salt,
    passwordHashHex: hashHex,
    totpSecretEnc: encryptText(totpSecret),
    passwordClaimed: true,
  });

  const office = getOfficeById(params.officeId);
  if (office) {
    office.memberCount = currentMembers.length + 1;
    officesMap.set(office.id, office);
  }

  persistToDisk();
  return {
    member: profile,
    otpauthUri: buildOtpAuthUri(normalizedEmail, totpSecret),
    totpSecret,
  };
}

export function updateTeamMemberInOffice(params: {
  officeId: string;
  memberId: string;
  role?: 'Titular' | 'Associado(a)';
  active?: boolean;
}): LawyerProfile | null {
  const cred = lawyerCredentials.get(params.memberId);
  if (!cred || cred.profile.officeId !== params.officeId || cred.profile.role === 'SuperAdmin') {
    return null;
  }

  if (params.role === 'Titular' || params.role === 'Associado(a)') {
    cred.profile.role = params.role;
  }
  if (typeof params.active === 'boolean') {
    cred.profile.active = params.active;
  }
  lawyerCredentials.set(params.memberId, cred);
  persistToDisk();
  return cred.profile;
}

// ---------- Billing & Asaas Orders (Idempotent Activation) ----------

export function getLatestOrderByOffice(officeId: string): PurchaseOrder | null {
  const list = Array.from(purchaseOrders.values())
    .filter((o) => o.officeId === officeId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return list[0] ?? null;
}

export function getPendingOrderByOffice(officeId: string): PurchaseOrder | null {
  return (
    Array.from(purchaseOrders.values()).find(
      (o) => o.officeId === officeId && o.status === 'pendente'
    ) ?? null
  );
}

export function savePurchaseOrder(order: PurchaseOrder): void {
  purchaseOrders.set(order.id, order);
  persistToDisk();
}

export function findOrderByAsaasPaymentId(asaasPaymentId: string): PurchaseOrder | null {
  for (const ord of purchaseOrders.values()) {
    if (ord.asaasPaymentId === asaasPaymentId) return ord;
  }
  return null;
}

export function activateOfficeFromOrderIdempotent(params: {
  asaasPaymentId: string;
  eventId: string;
}): {
  processed: boolean;
  alreadyPaid: boolean;
  office: Office | null;
  order: PurchaseOrder | null;
} {
  const order = findOrderByAsaasPaymentId(params.asaasPaymentId);
  if (!order) {
    return { processed: false, alreadyPaid: false, office: null, order: null };
  }

  if (order.processedEventIds.includes(params.eventId) || order.status === 'pago') {
    return {
      processed: true,
      alreadyPaid: true,
      office: getOfficeById(order.officeId),
      order,
    };
  }

  const now = new Date().toISOString();
  const receiptCode = order.receiptCode || `REC-${order.id.slice(-6).toUpperCase()}`;

  order.status = 'pago';
  order.paidAt = now;
  order.receiptCode = receiptCode;
  order.confirmationEmailSentAt = now;
  order.processedEventIds.push(params.eventId);
  purchaseOrders.set(order.id, order);

  const office = getOfficeById(order.officeId);
  if (office) {
    office.status = 'ativo';
    office.planLabel = 'Licença definitiva (R$ 400)';
    office.statusReason = 'Pagamento único confirmado via Asaas';
    office.demoCaseLimit = -1;
    office.paymentStatus = 'pago';
    office.paidAt = now;
    office.receiptCode = receiptCode;
    officesMap.set(office.id, office);

    // Update all active sessions for this office so user immediately stops seeing demo mode
    for (const [tok, sess] of activeSessions.entries()) {
      if (sess.officeId === office.id) {
        activeSessions.set(tok, { ...sess, isDemoMode: false });
      }
    }

    appendAccessLog({
      officeId: office.id,
      userId: 'sistema-asaas',
      userName: 'Sistema de Cobrança (Asaas)',
      action: `Licença definitiva liberada automaticamente (Recibo ${receiptCode}) — e-mail de confirmação registrado para ${office.ownerEmail}`,
      targetType: 'billing',
      targetId: order.id,
      targetLabel: office.name,
    });
  }

  persistToDisk();
  return { processed: true, alreadyPaid: false, office, order };
}

export function markOrderFailedFromWebhook(params: {
  asaasPaymentId: string;
  eventId: string;
  eventName: string;
}): void {
  const order = findOrderByAsaasPaymentId(params.asaasPaymentId);
  if (!order) return;
  if (order.processedEventIds.includes(params.eventId)) return;

  order.processedEventIds.push(params.eventId);
  if (order.status !== 'pago') {
    order.status = 'falhou';
  }
  purchaseOrders.set(order.id, order);

  const office = getOfficeById(order.officeId);
  if (office && office.status !== 'ativo') {
    office.paymentStatus = 'falhou';
    officesMap.set(office.id, office);
  }
  persistToDisk();
}

// ---------- Admin Operations (Metadata ONLY — ZERO client narrative access) ----------

export function getAdminOverview(): {
  metrics: {
    totalOffices: number;
    demoOffices: number;
    activeOffices: number;
    blockedOffices: number;
    convertedFromDemo: number;
    totalRevenueCents: number;
  };
  offices: AdminOfficeMetadata[];
  orders: PurchaseOrder[];
  adminLogs: AdminActionLog[];
} {
  const allOffices = Array.from(officesMap.values()).sort((a, b) =>
    a.createdAt < b.createdAt ? 1 : -1
  );

  const metadata: AdminOfficeMetadata[] = allOffices.map((o) => ({
    id: o.id,
    name: o.name,
    ownerEmail: o.ownerEmail,
    status: o.status,
    statusReason: o.statusReason,
    createdAt: o.createdAt,
    lastAccessAt: o.lastAccessAt,
    casesCount: countCasesByOffice(o.id),
    paymentStatus: o.paymentStatus,
    paidAt: o.paidAt,
    receiptCode: o.receiptCode,
  }));

  const orders = Array.from(purchaseOrders.values()).sort((a, b) =>
    a.createdAt < b.createdAt ? 1 : -1
  );

  const totalRevenueCents = orders
    .filter((ord) => ord.status === 'pago')
    .reduce((acc, ord) => acc + ord.amountCents, 0);

  return {
    metrics: {
      totalOffices: allOffices.length,
      demoOffices: allOffices.filter((o) => o.status === 'demo').length,
      activeOffices: allOffices.filter((o) => o.status === 'ativo').length,
      blockedOffices: allOffices.filter((o) => o.status === 'bloqueado').length,
      convertedFromDemo: allOffices.filter(
        (o) => o.status === 'ativo' && o.paymentStatus === 'pago'
      ).length,
      totalRevenueCents,
    },
    offices: metadata,
    orders,
    adminLogs: [...adminLogs],
  };
}

export function adminSetOfficeStatus(params: {
  adminEmail: string;
  officeId: string;
  status: OfficeAccountStatus;
  reason: string;
}): { office?: Office; error?: string } {
  const office = getOfficeById(params.officeId);
  if (!office) {
    return { error: 'Escritório não encontrado.' };
  }
  const now = new Date().toISOString();

  office.status = params.status;
  office.statusReason = params.reason.trim();
  if (params.status === 'ativo') {
    office.planLabel = 'Licença definitiva (liberação administrativa)';
    office.demoCaseLimit = -1;
    if (!office.receiptCode) {
      office.receiptCode = `ADM-${office.id.slice(-6).toUpperCase()}`;
    }
    if (!office.paidAt) {
      office.paidAt = now;
    }
  } else if (params.status === 'demo') {
    office.planLabel = 'Demonstração gratuita';
    office.demoCaseLimit = 1;
  }

  officesMap.set(office.id, office);

  if (params.status === 'bloqueado') {
    for (const [tok, sess] of activeSessions.entries()) {
      if (sess.officeId === office.id) {
        activeSessions.delete(tok);
      }
    }
  } else if (params.status === 'ativo') {
    for (const [tok, sess] of activeSessions.entries()) {
      if (sess.officeId === office.id) {
        activeSessions.set(tok, { ...sess, isDemoMode: false });
      }
    }
  }

  adminLogs.unshift({
    id: `admlog-${crypto.randomUUID().slice(0, 8)}`,
    adminEmail: params.adminEmail,
    officeId: office.id,
    officeName: office.name,
    action:
      params.status === 'ativo'
        ? 'Ativou escritório manualmente'
        : params.status === 'bloqueado'
          ? 'Bloqueou escritório manualmente'
          : 'Retornou escritório para demonstração',
    reason: params.reason.trim(),
    timestamp: now,
  });

  persistToDisk();
  return { office };
}

export function getSessionByToken(token: string): SessionRecord | null {
  return activeSessions.get(token) ?? null;
}

export function revokeSession(token: string): void {
  activeSessions.delete(token);
  persistToDisk();
}

loadFromDiskOrSeed();
