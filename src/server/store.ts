import crypto from 'crypto';
import type {
  AccessLogEntry,
  AdminActionLog,
  AdminOfficeMetadata,
  BackupExportSummary,
  ConfirmedDeadline,
  ConsentRecord,
  FeeProposal,
  LawyerProfile,
  LegalCase,
  Office,
  OfficeAccountStatus,
  OfficeUsageSummary,
  OrderType,
  PurchaseOrder,
} from '../types.ts';
import {
  ADDON_PACKAGES,
  BASE_MONTHLY_AUDIO_MINUTES,
  BASE_MONTHLY_BACKUPS,
  DEMO_AUDIO_MINUTES,
  LGPD_TERM_CURRENT,
  MAINTENANCE_DURATION_DAYS,
  MAINTENANCE_EXTRA_AUDIO_MINUTES,
  MAINTENANCE_EXTRA_BACKUPS,
} from '../types.ts';
import { decryptText, encryptText, type EncryptedBlob } from './crypto.ts';
import { getFirebaseAdminFirestore } from './firebaseAdmin.ts';
import { createFirestoreDbAdapter, type StoreDbAdapter } from './storeAdapter.ts';

export const ADMIN_EMAIL = 'comercial@avatix.com.br';

export const COLLECTIONS = {
  offices: 'offices',
  users: 'users',
  cases: 'cases',
  deadlines: 'deadlines',
  feeProposals: 'feeProposals',
  accessLogs: 'accessLogs',
  sessions: 'sessions',
  payments: 'payments',
  consentRecords: 'consentRecords',
  adminLogs: 'adminLogs',
  backups: 'backups',
  passwordResets: 'passwordResets',
} as const;

export interface StoredLegalCaseDoc
  extends Omit<LegalCase, 'originalNarrative' | 'transcriptText'> {
  encryptedNarrative: EncryptedBlob;
  encryptedTranscript: EncryptedBlob | null;
}

export interface StoredUserDoc extends LawyerProfile {
  passwordSalt: string;
  passwordHashHex: string;
  passwordClaimed: boolean;
}

export interface SessionRecord {
  token: string;
  userId: string;
  officeId: string;
  isDemoMode: boolean;
  isAdmin: boolean;
  createdAt: string;
  expiresAt: string;
  authProvider: 'google' | 'password' | 'demo';
}

interface StoredSessionDoc {
  tokenHash: string;
  userId: string;
  officeId: string;
  isDemoMode: boolean;
  isAdmin: boolean;
  createdAt: string;
  expiresAt: string;
  authProvider: 'google' | 'password' | 'demo';
}

interface StoredPasswordResetDoc {
  email: string;
  codeHash: string;
  expiresAt: number;
  createdAt: string;
}

let customAdapter: StoreDbAdapter | null = null;
let firestoreAdapter: StoreDbAdapter | null = null;

export function setStoreAdapter(adapter: StoreDbAdapter | null): void {
  customAdapter = adapter;
}

function getDb(): StoreDbAdapter {
  if (customAdapter) return customAdapter;
  if (!firestoreAdapter) {
    firestoreAdapter = createFirestoreDbAdapter(getFirebaseAdminFirestore());
  }
  return firestoreAdapter;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function relativeIsoDate(daysFromToday: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  return d.toISOString().slice(0, 10);
}

function minutesAgoIso(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

function sessionExpiryIso(days = 7): string {
  return new Date(Date.now() + days * 86_400_000).toISOString();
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

function stripPrivateUserFields(doc: StoredUserDoc): LawyerProfile {
  const {
    passwordSalt: _salt,
    passwordHashHex: _hash,
    passwordClaimed: _claimed,
    ...profile
  } = doc;
  return {
    ...profile,
    twoFactorEnabled: false,
  };
}

function encodeCaseDoc(c: LegalCase): StoredLegalCaseDoc {
  const { originalNarrative, transcriptText, ...meta } = c;
  return {
    ...meta,
    encryptedNarrative: encryptText(originalNarrative),
    encryptedTranscript: transcriptText !== null ? encryptText(transcriptText) : null,
  };
}

function decodeCaseDoc(doc: StoredLegalCaseDoc): LegalCase {
  const { encryptedNarrative, encryptedTranscript, ...meta } = doc;
  return {
    ...meta,
    attachments: meta.attachments ?? [],
    intakeSheet: {
      ...meta.intakeSheet,
      aiSuggestions: meta.intakeSheet?.aiSuggestions ?? [],
    },
    originalNarrative: decryptText(encryptedNarrative),
    transcriptText: encryptedTranscript ? decryptText(encryptedTranscript) : null,
  };
}

function buildConsentRecordFromCase(c: LegalCase): ConsentRecord {
  return {
    id: `consent-${c.id}`,
    officeId: c.officeId,
    caseId: c.id,
    clientName: c.clientName,
    granted: c.consent.granted,
    grantedAt: c.consent.grantedAt,
    channel: c.consent.channel,
    purposeSummary: c.consent.purposeSummary,
    recordedBy: c.consent.recordedBy,
    termVersion: c.consent.termVersion,
    termDate: c.consent.termDate,
  };
}

async function createSessionDoc(params: {
  userId: string;
  officeId: string;
  isDemoMode: boolean;
  isAdmin: boolean;
  authProvider: 'google' | 'password' | 'demo';
}): Promise<SessionRecord> {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = sha256Hex(token);
  const now = new Date().toISOString();
  const expiresAt = sessionExpiryIso(7);
  const stored: StoredSessionDoc = {
    tokenHash,
    userId: params.userId,
    officeId: params.officeId,
    isDemoMode: params.isDemoMode,
    isAdmin: params.isAdmin,
    createdAt: now,
    expiresAt,
    authProvider: params.authProvider,
  };
  await getDb().setDoc(COLLECTIONS.sessions, tokenHash, stored as unknown as Record<string, unknown>);
  return {
    token,
    userId: params.userId,
    officeId: params.officeId,
    isDemoMode: params.isDemoMode,
    isAdmin: params.isAdmin,
    createdAt: now,
    expiresAt,
    authProvider: params.authProvider,
  };
}

async function findUserDocByEmail(email: string): Promise<StoredUserDoc | null> {
  const normalized = email.trim().toLowerCase();
  const rows = await getDb().queryDocs<StoredUserDoc>(COLLECTIONS.users, {
    filters: [{ field: 'email', op: '==', value: normalized }],
    limit: 1,
  });
  return rows[0] ?? null;
}

// ---------- Demo Seed (Explicit Sandbox Only — never overwrites real offices) ----------

export async function ensureSeededDemoOffice(): Promise<{ office: Office; lawyer: LawyerProfile }> {
  const db = getDb();
  const existingOffice = await db.getDoc<Office>(COLLECTIONS.offices, 'office-silva-rocha');
  const existingLawyer = await db.getDoc<StoredUserDoc>(COLLECTIONS.users, 'lawyer-beatriz');
  if (existingOffice && existingLawyer) {
    return { office: existingOffice, lawyer: stripPrivateUserFields(existingLawyer) };
  }
  await seedDemoSandboxRecords();
  const office = (await db.getDoc<Office>(COLLECTIONS.offices, 'office-silva-rocha'))!;
  const lawyer = (await db.getDoc<StoredUserDoc>(COLLECTIONS.users, 'lawyer-beatriz'))!;
  return { office, lawyer: stripPrivateUserFields(lawyer) };
}

export async function seedDemoSandboxRecords(): Promise<void> {
  const db = getDb();
  const demoOfficeId = 'office-silva-rocha';
  const now = new Date().toISOString();

  // Delete existing demo office cases, deadlines, proposals (keep audit logs)
  const existingCases = await db.queryDocs<StoredLegalCaseDoc>(COLLECTIONS.cases, {
    filters: [{ field: 'officeId', op: '==', value: demoOfficeId }],
  });
  const existingDeadlines = await db.queryDocs<ConfirmedDeadline>(COLLECTIONS.deadlines, {
    filters: [{ field: 'officeId', op: '==', value: demoOfficeId }],
  });
  const existingProposals = await db.queryDocs<FeeProposal>(COLLECTIONS.feeProposals, {
    filters: [{ field: 'officeId', op: '==', value: demoOfficeId }],
  });

  const cleanupOps = [
    ...existingCases.map((c) => ({ type: 'delete' as const, collection: COLLECTIONS.cases, id: c.id })),
    ...existingDeadlines.map((d) => ({
      type: 'delete' as const,
      collection: COLLECTIONS.deadlines,
      id: d.id,
    })),
    ...existingProposals.map((p) => ({
      type: 'delete' as const,
      collection: COLLECTIONS.feeProposals,
      id: p.id,
    })),
  ];
  if (cleanupOps.length > 0) {
    await db.runBatch(cleanupOps);
  }

  const demoOffice: Office = {
    id: demoOfficeId,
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
    lastAccessAt: now,
    paymentStatus: 'nenhum',
    paidAt: null,
    receiptCode: null,
  };

  const randPass1 = hashPassword(crypto.randomBytes(24).toString('hex'));
  const randPass2 = hashPassword(crypto.randomBytes(24).toString('hex'));

  const beatriz: StoredUserDoc = {
    id: 'lawyer-beatriz',
    officeId: demoOfficeId,
    name: 'Dra. Beatriz Silva',
    oab: 'OAB/SP 999.104 (Fictício)',
    email: 'beatriz@silvarocha.ficticio.br',
    role: 'Titular',
    twoFactorEnabled: false,
    active: true,
    authProvider: 'demo',
    googleUid: null,
    createdAt: minutesAgoIso(2400),
    updatedAt: now,
    passwordSalt: randPass1.salt,
    passwordHashHex: randPass1.hashHex,
    passwordClaimed: true,
  };

  const lucas: StoredUserDoc = {
    id: 'lawyer-lucas',
    officeId: demoOfficeId,
    name: 'Dr. Lucas Rocha',
    oab: 'OAB/SP 999.218 (Fictício)',
    email: 'lucas@silvarocha.ficticio.br',
    role: 'Associado(a)',
    twoFactorEnabled: false,
    active: true,
    authProvider: 'demo',
    googleUid: null,
    createdAt: minutesAgoIso(2300),
    updatedAt: now,
    passwordSalt: randPass2.salt,
    passwordHashHex: randPass2.hashHex,
    passwordClaimed: true,
  };

  const case1Narrative =
    'Doutora, fui mandado embora ontem da Transportadora Horizonte Express sem justa causa depois de 4 anos trabalhando como motorista. Eles falaram que vão pagar o acerto só mês que vem parcelado em 3 vezes e não querem dar a guia do seguro-desemprego agora. O RH marcou uma reunião para assinar uns papéis na sexta-feira agora e estou com medo de assinar errado.';

  const case1: LegalCase = {
    id: 'caso-ficticio-101',
    officeId: demoOfficeId,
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
          description: 'Cliente informou aproximadamente 4 anos de trabalho como motorista.',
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

  const deadline1: ConfirmedDeadline = {
    id: 'prazo-101-1',
    caseId: case1.id,
    officeId: demoOfficeId,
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
  };

  const log1: AccessLogEntry = {
    id: 'log-1',
    officeId: demoOfficeId,
    userId: 'lawyer-beatriz',
    userName: 'Dra. Beatriz Silva',
    action: 'Cadastrou atendimento fictício de demonstração',
    targetType: 'case',
    targetId: case1.id,
    targetLabel: case1.clientName,
    timestamp: minutesAgoIso(95),
  };

  await db.runBatch([
    {
      type: 'set',
      collection: COLLECTIONS.offices,
      id: demoOffice.id,
      data: demoOffice as unknown as Record<string, unknown>,
    },
    {
      type: 'set',
      collection: COLLECTIONS.users,
      id: beatriz.id,
      data: beatriz as unknown as Record<string, unknown>,
    },
    {
      type: 'set',
      collection: COLLECTIONS.users,
      id: lucas.id,
      data: lucas as unknown as Record<string, unknown>,
    },
    {
      type: 'set',
      collection: COLLECTIONS.cases,
      id: case1.id,
      data: encodeCaseDoc(case1) as unknown as Record<string, unknown>,
    },
    {
      type: 'set',
      collection: COLLECTIONS.consentRecords,
      id: `consent-${case1.id}`,
      data: buildConsentRecordFromCase(case1) as unknown as Record<string, unknown>,
    },
    {
      type: 'set',
      collection: COLLECTIONS.deadlines,
      id: deadline1.id,
      data: deadline1 as unknown as Record<string, unknown>,
    },
    {
      type: 'set',
      collection: COLLECTIONS.accessLogs,
      id: log1.id,
      data: log1 as unknown as Record<string, unknown>,
    },
  ]);
}

export async function resetDemoDataToDefault(): Promise<void> {
  await seedDemoSandboxRecords();
}

// ---------- Offices, Users & Members ----------

export async function getOfficeById(officeId: string): Promise<Office | null> {
  if (!officeId) return null;
  return getDb().getDoc<Office>(COLLECTIONS.offices, officeId);
}

export async function updateOffice(office: Office): Promise<void> {
  await getDb().setDoc(COLLECTIONS.offices, office.id, office as unknown as Record<string, unknown>);
}

export async function getLawyerById(lawyerId: string): Promise<LawyerProfile | null> {
  if (!lawyerId) return null;
  const doc = await getDb().getDoc<StoredUserDoc>(COLLECTIONS.users, lawyerId);
  return doc ? stripPrivateUserFields(doc) : null;
}

export async function getMembersByOffice(officeId: string): Promise<LawyerProfile[]> {
  const rows = await getDb().queryDocs<StoredUserDoc>(COLLECTIONS.users, {
    filters: [{ field: 'officeId', op: '==', value: officeId }],
  });
  return rows
    .filter((u) => u.role !== 'SuperAdmin')
    .map(stripPrivateUserFields)
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

// ---------- Cases & Consent Records (AES-256-GCM encrypted at rest) ----------

export async function saveCaseEncrypted(c: LegalCase, isNew = false): Promise<void> {
  const db = getDb();
  const encoded = encodeCaseDoc(c);
  if (isNew) {
    const consentRecord = buildConsentRecordFromCase(c);
    await db.runBatch([
      {
        type: 'set',
        collection: COLLECTIONS.cases,
        id: c.id,
        data: encoded as unknown as Record<string, unknown>,
      },
      {
        type: 'set',
        collection: COLLECTIONS.consentRecords,
        id: consentRecord.id,
        data: consentRecord as unknown as Record<string, unknown>,
      },
    ]);
    return;
  }
  await db.setDoc(COLLECTIONS.cases, c.id, encoded as unknown as Record<string, unknown>);
}

export async function getCasesByOffice(officeId: string): Promise<LegalCase[]> {
  const docs = await getDb().queryDocs<StoredLegalCaseDoc>(COLLECTIONS.cases, {
    filters: [{ field: 'officeId', op: '==', value: officeId }],
    orderBy: [{ field: 'updatedAt', direction: 'desc' }],
  });
  return docs.map(decodeCaseDoc);
}

export async function countCasesByOffice(officeId: string): Promise<number> {
  return getDb().countDocs(COLLECTIONS.cases, [
    { field: 'officeId', op: '==', value: officeId },
  ]);
}

export async function getCaseByIdForOffice(
  caseId: string,
  officeId: string
): Promise<LegalCase | null> {
  const doc = await getDb().getDoc<StoredLegalCaseDoc>(COLLECTIONS.cases, caseId);
  if (!doc || doc.officeId !== officeId) return null;
  return decodeCaseDoc(doc);
}

export async function deleteCaseForOffice(caseId: string, officeId: string): Promise<boolean> {
  const db = getDb();
  const doc = await db.getDoc<StoredLegalCaseDoc>(COLLECTIONS.cases, caseId);
  if (!doc || doc.officeId !== officeId) return false;

  const officeDeadlines = await db.queryDocs<ConfirmedDeadline>(COLLECTIONS.deadlines, {
    filters: [{ field: 'officeId', op: '==', value: officeId }],
  });
  const officeProposals = await db.queryDocs<FeeProposal>(COLLECTIONS.feeProposals, {
    filters: [{ field: 'officeId', op: '==', value: officeId }],
  });

  const ops = [
    { type: 'delete' as const, collection: COLLECTIONS.cases, id: caseId },
    { type: 'delete' as const, collection: COLLECTIONS.consentRecords, id: `consent-${caseId}` },
    ...officeDeadlines
      .filter((d) => d.caseId === caseId)
      .map((d) => ({ type: 'delete' as const, collection: COLLECTIONS.deadlines, id: d.id })),
    ...officeProposals
      .filter((p) => p.caseId === caseId)
      .map((p) => ({ type: 'delete' as const, collection: COLLECTIONS.feeProposals, id: p.id })),
  ];

  // Note: accessLogs are strictly preserved for LGPD audit trail
  await db.runBatch(ops);
  return true;
}

export async function getConsentRecordsByOffice(officeId: string): Promise<ConsentRecord[]> {
  return getDb().queryDocs<ConsentRecord>(COLLECTIONS.consentRecords, {
    filters: [{ field: 'officeId', op: '==', value: officeId }],
    orderBy: [{ field: 'grantedAt', direction: 'desc' }],
  });
}

// ---------- Deadlines ----------

export async function getDeadlinesByOffice(officeId: string): Promise<ConfirmedDeadline[]> {
  return getDb().queryDocs<ConfirmedDeadline>(COLLECTIONS.deadlines, {
    filters: [{ field: 'officeId', op: '==', value: officeId }],
    orderBy: [{ field: 'dueDate', direction: 'asc' }],
  });
}

export async function saveDeadline(dl: ConfirmedDeadline): Promise<void> {
  await getDb().setDoc(COLLECTIONS.deadlines, dl.id, dl as unknown as Record<string, unknown>);
}

export async function getDeadlineForOffice(
  id: string,
  officeId: string
): Promise<ConfirmedDeadline | null> {
  const dl = await getDb().getDoc<ConfirmedDeadline>(COLLECTIONS.deadlines, id);
  if (!dl || dl.officeId !== officeId) return null;
  return dl;
}

// ---------- Fee Proposals ----------

export async function getProposalsByOffice(officeId: string): Promise<FeeProposal[]> {
  return getDb().queryDocs<FeeProposal>(COLLECTIONS.feeProposals, {
    filters: [{ field: 'officeId', op: '==', value: officeId }],
    orderBy: [{ field: 'createdAt', direction: 'desc' }],
  });
}

export async function getProposalForOffice(
  id: string,
  officeId: string
): Promise<FeeProposal | null> {
  const p = await getDb().getDoc<FeeProposal>(COLLECTIONS.feeProposals, id);
  if (!p || p.officeId !== officeId) return null;
  return p;
}

export async function saveProposal(prop: FeeProposal): Promise<void> {
  await getDb().setDoc(COLLECTIONS.feeProposals, prop.id, prop as unknown as Record<string, unknown>);
}

// ---------- Access Logs (Audit Trail) ----------

export async function getAccessLogsByOffice(officeId: string): Promise<AccessLogEntry[]> {
  return getDb().queryDocs<AccessLogEntry>(COLLECTIONS.accessLogs, {
    filters: [{ field: 'officeId', op: '==', value: officeId }],
    orderBy: [{ field: 'timestamp', direction: 'desc' }],
    limit: 200,
  });
}

export async function appendAccessLog(
  entry: Omit<AccessLogEntry, 'id' | 'timestamp'>
): Promise<AccessLogEntry> {
  const db = getDb();
  const full: AccessLogEntry = {
    ...entry,
    id: `log-${crypto.randomUUID().slice(0, 8)}`,
    timestamp: new Date().toISOString(),
  };
  await db.setDoc(COLLECTIONS.accessLogs, full.id, full as unknown as Record<string, unknown>);
  return full;
}

// ---------- Google Sign-In (Primary Auth — NO 2FA) ----------

export async function authenticateWithGoogle(params: {
  email: string;
  name: string;
  uid: string;
  emailVerified: boolean;
  intendedFlow?: 'demo' | 'purchase';
}): Promise<{
  session?: SessionRecord;
  lawyer?: LawyerProfile;
  office?: Office | null;
  isNewAccount?: boolean;
  intendedFlow?: 'demo' | 'purchase';
  error?: string;
}> {
  if (!params.emailVerified) {
    return { error: 'Sua conta Google precisa ter o e-mail verificado para entrar.' };
  }

  const normalizedEmail = params.email.trim().toLowerCase();
  const db = getDb();
  const now = new Date().toISOString();

  // Admin AVATIX (comercial@avatix.com.br) enters Admin panel directly
  if (normalizedEmail === ADMIN_EMAIL) {
    let adminDoc = await findUserDocByEmail(ADMIN_EMAIL);
    if (!adminDoc) {
      adminDoc = {
        id: 'admin-elizandro',
        officeId: 'avatix-admin',
        name: params.name.trim() || 'Elizandro (AVATIX)',
        oab: 'Admin SaaS',
        email: ADMIN_EMAIL,
        role: 'SuperAdmin',
        twoFactorEnabled: false,
        active: true,
        authProvider: 'google',
        googleUid: params.uid,
        createdAt: now,
        updatedAt: now,
        passwordSalt: '',
        passwordHashHex: '',
        passwordClaimed: false,
      };
    } else {
      adminDoc = {
        ...adminDoc,
        role: 'SuperAdmin',
        active: true,
        authProvider: 'google',
        googleUid: params.uid,
        updatedAt: now,
      };
    }
    await db.setDoc(COLLECTIONS.users, adminDoc.id, adminDoc as unknown as Record<string, unknown>);
    const session = await createSessionDoc({
      userId: adminDoc.id,
      officeId: 'avatix-admin',
      isDemoMode: false,
      isAdmin: true,
      authProvider: 'google',
    });
    return {
      session,
      lawyer: stripPrivateUserFields(adminDoc),
      office: null,
      isNewAccount: false,
    };
  }

  // Existing user (demo or paid) -> preserve all data & check if blocked
  const existingUser = await findUserDocByEmail(normalizedEmail);
  if (existingUser) {
    if (!existingUser.active) {
      return { error: 'Usuário desativado pelo titular do escritório.' };
    }
    const office = await getOfficeById(existingUser.officeId);
    if (!office) {
      return { error: 'Escritório vinculado não encontrado.' };
    }
    if (office.status === 'bloqueado') {
      return {
        error: `Acesso do escritório bloqueado: ${office.statusReason || 'entre em contato com comercial@avatix.com.br'}.`,
      };
    }

    const updatedUser: StoredUserDoc = {
      ...existingUser,
      googleUid: existingUser.googleUid || params.uid,
      authProvider: existingUser.authProvider || 'google',
      twoFactorEnabled: false,
      updatedAt: now,
    };
    const updatedOffice: Office = {
      ...office,
      lastAccessAt: now,
    };
    await db.runBatch([
      {
        type: 'set',
        collection: COLLECTIONS.users,
        id: updatedUser.id,
        data: updatedUser as unknown as Record<string, unknown>,
      },
      {
        type: 'set',
        collection: COLLECTIONS.offices,
        id: updatedOffice.id,
        data: updatedOffice as unknown as Record<string, unknown>,
      },
    ]);

    const session = await createSessionDoc({
      userId: updatedUser.id,
      officeId: updatedOffice.id,
      isDemoMode: updatedOffice.status === 'demo',
      isAdmin: false,
      authProvider: 'google',
    });

    await appendAccessLog({
      officeId: updatedOffice.id,
      userId: updatedUser.id,
      userName: updatedUser.name,
      action: 'Entrou no sistema com Google',
      targetType: 'auth',
      targetId: updatedOffice.id,
      targetLabel: updatedOffice.name,
    });

    return {
      session,
      lawyer: stripPrivateUserFields(updatedUser),
      office: updatedOffice,
      isNewAccount: false,
      intendedFlow: params.intendedFlow,
    };
  }

  // New Google account -> creates isolated demo office (1 complete case limit)
  const officeId = `office-${crypto.randomUUID().slice(0, 8)}`;
  const lawyerId = `lawyer-${crypto.randomUUID().slice(0, 8)}`;
  const displayName = params.name.trim() || normalizedEmail.split('@')[0];
  const officeName = `Escritório ${displayName}`;

  const newOffice: Office = {
    id: officeId,
    name: officeName,
    ownerEmail: normalizedEmail,
    ownerDocument: '',
    planLabel: 'Demonstração gratuita',
    status: 'demo',
    statusReason: 'Cadastro gratuito via Google (1 atendimento completo incluído)',
    demoCaseLimit: 1,
    memberCount: 1,
    city: 'Brasil',
    pixKey: normalizedEmail,
    pixKeyType: 'E-mail',
    pixBeneficiary: officeName.slice(0, 25),
    createdAt: now,
    lastAccessAt: now,
    paymentStatus: 'nenhum',
    paidAt: null,
    receiptCode: null,
  };

  const newUser: StoredUserDoc = {
    id: lawyerId,
    officeId,
    name: displayName,
    oab: 'OAB a informar',
    email: normalizedEmail,
    role: 'Titular',
    twoFactorEnabled: false,
    active: true,
    authProvider: 'google',
    googleUid: params.uid,
    createdAt: now,
    updatedAt: now,
    passwordSalt: '',
    passwordHashHex: '',
    passwordClaimed: false,
  };

  await db.runBatch([
    {
      type: 'set',
      collection: COLLECTIONS.offices,
      id: officeId,
      data: newOffice as unknown as Record<string, unknown>,
    },
    {
      type: 'set',
      collection: COLLECTIONS.users,
      id: lawyerId,
      data: newUser as unknown as Record<string, unknown>,
    },
  ]);

  const session = await createSessionDoc({
    userId: lawyerId,
    officeId,
    isDemoMode: true,
    isAdmin: false,
    authProvider: 'google',
  });

  await appendAccessLog({
    officeId,
    userId: lawyerId,
    userName: newUser.name,
    action: 'Criou escritório em demonstração gratuita com Google',
    targetType: 'auth',
    targetId: officeId,
    targetLabel: newOffice.name,
  });

  return {
    session,
    lawyer: stripPrivateUserFields(newUser),
    office: newOffice,
    isNewAccount: true,
    intendedFlow: params.intendedFlow,
  };
}

// ---------- Direct Email/Password Login & Registration (NO 2FA) ----------

export async function registerOfficeDirect(params: {
  officeName: string;
  lawyerName: string;
  oab: string;
  email: string;
  ownerDocument: string;
  password: string;
  intendedFlow: 'demo' | 'purchase';
}): Promise<{
  session?: SessionRecord;
  lawyer?: LawyerProfile;
  office?: Office;
  intendedFlow?: 'demo' | 'purchase';
  error?: string;
}> {
  const normalizedEmail = params.email.trim().toLowerCase();
  if (normalizedEmail === ADMIN_EMAIL) {
    return { error: 'A conta administrativa deve entrar com Google.' };
  }
  const duplicate = await findUserDocByEmail(normalizedEmail);
  if (duplicate) {
    return { error: 'Já existe uma conta cadastrada com este e-mail.' };
  }

  const now = new Date().toISOString();
  const officeId = `office-${crypto.randomUUID().slice(0, 8)}`;
  const lawyerId = `lawyer-${crypto.randomUUID().slice(0, 8)}`;
  const { salt, hashHex } = hashPassword(params.password);

  const newOffice: Office = {
    id: officeId,
    name: params.officeName.trim(),
    ownerEmail: normalizedEmail,
    ownerDocument: params.ownerDocument.trim(),
    planLabel: 'Demonstração gratuita',
    status: 'demo',
    statusReason: 'Cadastro gratuito (1 atendimento completo incluído)',
    demoCaseLimit: 1,
    memberCount: 1,
    city: 'Brasil',
    pixKey: normalizedEmail,
    pixKeyType: 'E-mail',
    pixBeneficiary: params.officeName.trim().slice(0, 25),
    createdAt: now,
    lastAccessAt: now,
    paymentStatus: 'nenhum',
    paidAt: null,
    receiptCode: null,
  };

  const newUser: StoredUserDoc = {
    id: lawyerId,
    officeId,
    name: params.lawyerName.trim(),
    oab: params.oab.trim() || 'OAB a informar',
    email: normalizedEmail,
    role: 'Titular',
    twoFactorEnabled: false,
    active: true,
    authProvider: 'password',
    googleUid: null,
    createdAt: now,
    updatedAt: now,
    passwordSalt: salt,
    passwordHashHex: hashHex,
    passwordClaimed: true,
  };

  await getDb().runBatch([
    {
      type: 'set',
      collection: COLLECTIONS.offices,
      id: officeId,
      data: newOffice as unknown as Record<string, unknown>,
    },
    {
      type: 'set',
      collection: COLLECTIONS.users,
      id: lawyerId,
      data: newUser as unknown as Record<string, unknown>,
    },
  ]);

  const session = await createSessionDoc({
    userId: lawyerId,
    officeId,
    isDemoMode: true,
    isAdmin: false,
    authProvider: 'password',
  });

  await appendAccessLog({
    officeId,
    userId: lawyerId,
    userName: newUser.name,
    action: 'Cadastrou escritório em demonstração gratuita',
    targetType: 'auth',
    targetId: officeId,
    targetLabel: newOffice.name,
  });

  return {
    session,
    lawyer: stripPrivateUserFields(newUser),
    office: newOffice,
    intendedFlow: params.intendedFlow,
  };
}

export async function authenticateByEmailAndPasswordDirect(
  email: string,
  password: string
): Promise<{
  session?: SessionRecord;
  lawyer?: LawyerProfile;
  office?: Office | null;
  error?: string;
}> {
  const normalizedEmail = email.trim().toLowerCase();
  const entry = await findUserDocByEmail(normalizedEmail);
  if (!entry || !entry.active) {
    return { error: 'E-mail ou senha inválidos, ou usuário desativado.' };
  }
  if (!entry.passwordClaimed || !entry.passwordHashHex) {
    return {
      error:
        'Esta conta foi criada com Google. Clique em "Entrar com Google" acima para acessar.',
    };
  }
  if (!checkPassword(password, entry.passwordSalt, entry.passwordHashHex)) {
    return { error: 'E-mail ou senha inválidos.' };
  }

  const isAdmin = entry.role === 'SuperAdmin';
  let office: Office | null = null;
  const now = new Date().toISOString();

  if (!isAdmin) {
    office = await getOfficeById(entry.officeId);
    if (!office) {
      return { error: 'Escritório vinculado não encontrado.' };
    }
    if (office.status === 'bloqueado') {
      return {
        error: `Acesso do escritório bloqueado: ${office.statusReason || 'entre em contato com comercial@avatix.com.br'}.`,
      };
    }
    office = { ...office, lastAccessAt: now };
    await updateOffice(office);
  }

  const session = await createSessionDoc({
    userId: entry.id,
    officeId: entry.officeId,
    isDemoMode: office?.status === 'demo',
    isAdmin,
    authProvider: 'password',
  });

  if (!isAdmin && office) {
    await appendAccessLog({
      officeId: office.id,
      userId: entry.id,
      userName: entry.name,
      action: 'Entrou no sistema com e-mail e senha',
      targetType: 'auth',
      targetId: office.id,
      targetLabel: office.name,
    });
  }

  return {
    session,
    lawyer: stripPrivateUserFields(entry),
    office,
  };
}

// ---------- Direct Sandbox Demo Entry (NO 2FA, fictional data only) ----------

export async function createDirectDemoSession(): Promise<{
  session: SessionRecord;
  lawyer: LawyerProfile;
  office: Office;
}> {
  const { office, lawyer } = await ensureSeededDemoOffice();
  const updatedOffice: Office = {
    ...office,
    lastAccessAt: new Date().toISOString(),
  };
  await updateOffice(updatedOffice);

  const session = await createSessionDoc({
    userId: lawyer.id,
    officeId: updatedOffice.id,
    isDemoMode: true,
    isAdmin: false,
    authProvider: 'demo',
  });

  return { session, lawyer, office: updatedOffice };
}

// ---------- Password Reset (Persisted in Firestore) ----------

export async function requestPasswordReset(email: string): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  const entry = await findUserDocByEmail(normalized);
  if (!entry || !entry.active || !entry.passwordClaimed) return false;

  const code = String(crypto.randomInt(100000, 999999));
  const docId = sha256Hex(normalized);
  const resetDoc: StoredPasswordResetDoc = {
    email: normalized,
    codeHash: sha256Hex(code),
    expiresAt: Date.now() + 10 * 60_000,
    createdAt: new Date().toISOString(),
  };
  await getDb().setDoc(
    COLLECTIONS.passwordResets,
    docId,
    resetDoc as unknown as Record<string, unknown>
  );
  // Server log only — never returned in API response
  console.log(`[Recuperação de senha] Código gerado para ${normalized}: ${code}`);
  return true;
}

export async function confirmPasswordReset(
  email: string,
  code: string,
  newPassword: string
): Promise<boolean> {
  const db = getDb();
  const normalized = email.trim().toLowerCase();
  const docId = sha256Hex(normalized);
  const pending = await db.getDoc<StoredPasswordResetDoc>(COLLECTIONS.passwordResets, docId);
  if (!pending || Date.now() > pending.expiresAt) {
    await db.deleteDoc(COLLECTIONS.passwordResets, docId);
    return false;
  }

  const candidateHash = sha256Hex(code.trim());
  const a = Buffer.from(candidateHash, 'hex');
  const b = Buffer.from(pending.codeHash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return false;
  }

  const entry = await findUserDocByEmail(normalized);
  if (!entry) return false;

  const { salt, hashHex } = hashPassword(newPassword);
  const updated: StoredUserDoc = {
    ...entry,
    passwordSalt: salt,
    passwordHashHex: hashHex,
    passwordClaimed: true,
    updatedAt: new Date().toISOString(),
  };
  await db.setDoc(COLLECTIONS.users, updated.id, updated as unknown as Record<string, unknown>);
  await db.deleteDoc(COLLECTIONS.passwordResets, docId);

  if (updated.role !== 'SuperAdmin') {
    await appendAccessLog({
      officeId: updated.officeId,
      userId: updated.id,
      userName: updated.name,
      action: 'Redefiniu a própria senha de acesso',
      targetType: 'auth',
      targetId: updated.id,
      targetLabel: updated.name,
    });
  }
  return true;
}

// ---------- Team Management (NO 2FA / TOTP) ----------

export async function addTeamMemberToOffice(params: {
  officeId: string;
  name: string;
  oab: string;
  email: string;
  role: 'Titular' | 'Associado(a)';
  password: string;
}): Promise<{ member?: LawyerProfile; error?: string }> {
  const currentMembers = await getMembersByOffice(params.officeId);
  if (currentMembers.length >= 5) {
    return { error: 'Limite de 5 usuários por escritório atingido neste plano.' };
  }

  const normalizedEmail = params.email.trim().toLowerCase();
  const duplicate = await findUserDocByEmail(normalizedEmail);
  if (duplicate) {
    return { error: 'Já existe um usuário cadastrado com este e-mail.' };
  }

  const now = new Date().toISOString();
  const { salt, hashHex } = hashPassword(params.password);
  const userDoc: StoredUserDoc = {
    id: `lawyer-${crypto.randomUUID().slice(0, 8)}`,
    officeId: params.officeId,
    name: params.name.trim(),
    oab: params.oab.trim() || 'OAB a informar',
    email: normalizedEmail,
    role: params.role,
    twoFactorEnabled: false,
    active: true,
    authProvider: 'password',
    googleUid: null,
    createdAt: now,
    updatedAt: now,
    passwordSalt: salt,
    passwordHashHex: hashHex,
    passwordClaimed: true,
  };

  await getDb().setDoc(COLLECTIONS.users, userDoc.id, userDoc as unknown as Record<string, unknown>);

  const office = await getOfficeById(params.officeId);
  if (office) {
    await updateOffice({ ...office, memberCount: currentMembers.length + 1 });
  }

  return { member: stripPrivateUserFields(userDoc) };
}

export async function updateTeamMemberInOffice(params: {
  officeId: string;
  memberId: string;
  role?: 'Titular' | 'Associado(a)';
  active?: boolean;
}): Promise<LawyerProfile | null> {
  const doc = await getDb().getDoc<StoredUserDoc>(COLLECTIONS.users, params.memberId);
  if (!doc || doc.officeId !== params.officeId || doc.role === 'SuperAdmin') {
    return null;
  }

  const updated: StoredUserDoc = {
    ...doc,
    role:
      params.role === 'Titular' || params.role === 'Associado(a)' ? params.role : doc.role,
    active: typeof params.active === 'boolean' ? params.active : doc.active,
    updatedAt: new Date().toISOString(),
  };
  await getDb().setDoc(COLLECTIONS.users, updated.id, updated as unknown as Record<string, unknown>);
  return stripPrivateUserFields(updated);
}

// ---------- Monthly Quotas (Audio & Office Backups) ----------

export function getCurrentUsagePeriod(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now);
  const year = parts.find((p) => p.type === 'year')?.value ?? String(now.getUTCFullYear());
  const month =
    parts.find((p) => p.type === 'month')?.value ?? String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function normalizeOfficeQuota(
  office: Office,
  now: Date = new Date()
): { office: Office; summary: OfficeUsageSummary; periodChanged: boolean } {
  const currentPeriod = getCurrentUsagePeriod(now);
  const periodChanged = office.usagePeriod !== currentPeriod;
  const monthlyAudioSecondsUsed = periodChanged
    ? 0
    : Math.max(0, Math.floor(office.monthlyAudioSecondsUsed ?? 0));
  const monthlyBackupsUsed = periodChanged
    ? 0
    : Math.max(0, Math.floor(office.monthlyBackupsUsed ?? 0));
  const extraAudioSecondsBalance = Math.max(0, Math.floor(office.extraAudioSecondsBalance ?? 0));
  const maintenanceExpiresAt = office.maintenanceExpiresAt ?? null;
  const maintenanceActive = Boolean(
    office.status === 'ativo' &&
      maintenanceExpiresAt &&
      Date.parse(maintenanceExpiresAt) > now.getTime()
  );

  const isDemoMode = office.status === 'demo';
  const audioBaseMinutes = isDemoMode ? DEMO_AUDIO_MINUTES : BASE_MONTHLY_AUDIO_MINUTES;
  const audioBaseSeconds = audioBaseMinutes * 60;
  const audioMaintenanceBonusSeconds = maintenanceActive
    ? MAINTENANCE_EXTRA_AUDIO_MINUTES * 60
    : 0;
  const audioIncludedSeconds = audioBaseSeconds + audioMaintenanceBonusSeconds;
  const audioMonthlyRemainingSeconds = Math.max(0, audioIncludedSeconds - monthlyAudioSecondsUsed);
  const audioTotalRemainingSeconds = audioMonthlyRemainingSeconds + extraAudioSecondsBalance;

  const backupsBaseLimit = isDemoMode ? 1 : BASE_MONTHLY_BACKUPS;
  const backupsMaintenanceBonus = maintenanceActive ? MAINTENANCE_EXTRA_BACKUPS : 0;
  const backupsLimit = backupsBaseLimit + backupsMaintenanceBonus;
  const backupsRemaining = Math.max(0, backupsLimit - monthlyBackupsUsed);

  const normalizedOffice: Office = {
    ...office,
    usagePeriod: currentPeriod,
    monthlyAudioSecondsUsed,
    monthlyBackupsUsed,
    extraAudioSecondsBalance,
    maintenanceExpiresAt,
  };

  const summary: OfficeUsageSummary = {
    usagePeriod: currentPeriod,
    audioIncludedSeconds,
    audioBaseSeconds,
    audioMaintenanceBonusSeconds,
    audioMonthlyUsedSeconds: monthlyAudioSecondsUsed,
    audioMonthlyRemainingSeconds,
    audioExtraBalanceSeconds: extraAudioSecondsBalance,
    audioTotalRemainingSeconds,
    backupsLimit,
    backupsBaseLimit,
    backupsMaintenanceBonus,
    backupsUsed: monthlyBackupsUsed,
    backupsRemaining,
    maintenanceActive,
    maintenanceExpiresAt,
    isDemoMode,
  };

  return { office: normalizedOffice, summary, periodChanged };
}

export function buildOfficeUsageSummary(office: Office, now: Date = new Date()): OfficeUsageSummary {
  return normalizeOfficeQuota(office, now).summary;
}

export async function consumeOfficeAudioSeconds(
  officeId: string,
  seconds: number,
  now: Date = new Date()
): Promise<{ ok: boolean; office: Office; summary: OfficeUsageSummary; deductedFromExtra: number }> {
  const existing = await getOfficeById(officeId);
  if (!existing) {
    throw new Error('Escritório não encontrado.');
  }
  const { office: norm, summary } = normalizeOfficeQuota(existing, now);
  const toCharge = Math.max(1, Math.ceil(seconds));

  const fromMonthly = Math.min(summary.audioMonthlyRemainingSeconds, toCharge);
  const remainingAfterMonthly = toCharge - fromMonthly;
  const fromExtra = Math.min(summary.audioExtraBalanceSeconds, remainingAfterMonthly);

  const updatedOffice: Office = {
    ...norm,
    monthlyAudioSecondsUsed: (norm.monthlyAudioSecondsUsed ?? 0) + fromMonthly,
    extraAudioSecondsBalance: Math.max(0, (norm.extraAudioSecondsBalance ?? 0) - fromExtra),
  };

  await updateOffice(updatedOffice);
  return {
    ok: remainingAfterMonthly <= summary.audioExtraBalanceSeconds,
    office: updatedOffice,
    summary: buildOfficeUsageSummary(updatedOffice, now),
    deductedFromExtra: fromExtra,
  };
}

export async function exportOfficeBackupAndConsumeQuota(
  officeId: string,
  lawyer: LawyerProfile,
  now: Date = new Date()
): Promise<{
  error?: string;
  code?: 'BACKUP_LIMIT_REACHED';
  summary?: OfficeUsageSummary;
  backupId?: string;
  snapshot?: Record<string, unknown>;
}> {
  const existing = await getOfficeById(officeId);
  if (!existing) {
    return { error: 'Escritório não encontrado.' };
  }

  const { office: norm, summary } = normalizeOfficeQuota(existing, now);
  if (summary.backupsRemaining <= 0) {
    return {
      code: 'BACKUP_LIMIT_REACHED',
      summary,
      error: `Você atingiu o limite de ${summary.backupsLimit} backup(s) do escritório neste mês (${summary.usagePeriod}). Contrate a Manutenção & Expansão Trimestral na aba Plano para liberar +${MAINTENANCE_EXTRA_BACKUPS} backups/mês.`,
    };
  }

  const db = getDb();
  const [rawCases, deadlines, feeProposals, consentRecords, accessLogs] = await Promise.all([
    db.queryDocs<StoredLegalCaseDoc>(COLLECTIONS.cases, {
      filters: [{ field: 'officeId', op: '==', value: officeId }],
    }),
    db.queryDocs<ConfirmedDeadline>(COLLECTIONS.deadlines, {
      filters: [{ field: 'officeId', op: '==', value: officeId }],
    }),
    db.queryDocs<FeeProposal>(COLLECTIONS.feeProposals, {
      filters: [{ field: 'officeId', op: '==', value: officeId }],
    }),
    db.queryDocs<ConsentRecord>(COLLECTIONS.consentRecords, {
      filters: [{ field: 'officeId', op: '==', value: officeId }],
    }),
    db.queryDocs<AccessLogEntry>(COLLECTIONS.accessLogs, {
      filters: [{ field: 'officeId', op: '==', value: officeId }],
    }),
  ]);

  const updatedOffice: Office = {
    ...norm,
    monthlyBackupsUsed: (norm.monthlyBackupsUsed ?? 0) + 1,
  };
  await updateOffice(updatedOffice);

  const backupId = `bkp-off-${now.toISOString().slice(0, 10)}-${crypto.randomUUID().slice(0, 6)}`;
  await appendAccessLog({
    officeId,
    userId: lawyer.id,
    userName: lawyer.name,
    action: `Gerou backup completo do escritório (${backupId} — ${updatedOffice.monthlyBackupsUsed}/${summary.backupsLimit} no mês)`,
    targetType: 'lgpd',
    targetId: backupId,
    targetLabel: updatedOffice.name,
  });

  const nextSummary = buildOfficeUsageSummary(updatedOffice, now);
  const decryptedCases = rawCases.map(decodeCaseDoc);

  return {
    backupId,
    summary: nextSummary,
    snapshot: {
      format: 'justriagem-office-backup-v1',
      backupId,
      exportedAt: now.toISOString(),
      usagePeriod: nextSummary.usagePeriod,
      exportedBy: `${lawyer.name} (${lawyer.email})`,
      office: {
        id: updatedOffice.id,
        name: updatedOffice.name,
        ownerEmail: updatedOffice.ownerEmail,
        city: updatedOffice.city,
        status: updatedOffice.status,
      },
      counts: {
        cases: decryptedCases.length,
        deadlines: deadlines.length,
        feeProposals: feeProposals.length,
        consentRecords: consentRecords.length,
        accessLogs: accessLogs.length,
      },
      data: {
        cases: decryptedCases,
        deadlines,
        feeProposals,
        consentRecords,
        accessLogs,
      },
    },
  };
}

// ---------- Billing & Asaas Orders (Idempotent Activation) ----------

export async function getOrdersByOffice(officeId: string): Promise<PurchaseOrder[]> {
  return getDb().queryDocs<PurchaseOrder>(COLLECTIONS.payments, {
    filters: [{ field: 'officeId', op: '==', value: officeId }],
    orderBy: [{ field: 'createdAt', direction: 'desc' }],
    limit: 50,
  });
}

export async function getLatestOrderByOffice(officeId: string): Promise<PurchaseOrder | null> {
  const list = await getOrdersByOffice(officeId);
  return list[0] ?? null;
}

export async function getPendingOrderByOffice(
  officeId: string,
  orderType: OrderType = 'license'
): Promise<PurchaseOrder | null> {
  const list = await getDb().queryDocs<PurchaseOrder>(COLLECTIONS.payments, {
    filters: [
      { field: 'officeId', op: '==', value: officeId },
      { field: 'status', op: '==', value: 'pendente' },
    ],
  });
  return (
    list.find((ord) => {
      const normalizedType: OrderType = ord.orderType ?? 'license';
      return normalizedType === orderType;
    }) ?? null
  );
}

export async function savePurchaseOrder(order: PurchaseOrder): Promise<void> {
  await getDb().setDoc(COLLECTIONS.payments, order.id, order as unknown as Record<string, unknown>);
}

export async function findOrderByAsaasPaymentId(
  asaasPaymentId: string
): Promise<PurchaseOrder | null> {
  const list = await getDb().queryDocs<PurchaseOrder>(COLLECTIONS.payments, {
    filters: [{ field: 'asaasPaymentId', op: '==', value: asaasPaymentId }],
    limit: 1,
  });
  return list[0] ?? null;
}

export async function activateOfficeFromOrderIdempotent(params: {
  asaasPaymentId: string;
  eventId: string;
}): Promise<{
  processed: boolean;
  alreadyPaid: boolean;
  office: Office | null;
  order: PurchaseOrder | null;
}> {
  const order = await findOrderByAsaasPaymentId(params.asaasPaymentId);
  if (!order) {
    return { processed: false, alreadyPaid: false, office: null, order: null };
  }

  if (order.processedEventIds.includes(params.eventId) || order.status === 'pago') {
    return {
      processed: true,
      alreadyPaid: true,
      office: await getOfficeById(order.officeId),
      order,
    };
  }

  const db = getDb();
  const nowDate = new Date();
  const now = nowDate.toISOString();
  const effectiveOrderType: OrderType = order.orderType ?? 'license';
  const receiptCode = order.receiptCode || `REC-${order.id.slice(-6).toUpperCase()}`;

  const updatedOrder: PurchaseOrder = {
    ...order,
    orderType: effectiveOrderType,
    status: 'pago',
    paidAt: now,
    receiptCode,
    confirmationEmailSentAt: now,
    processedEventIds: [...order.processedEventIds, params.eventId],
  };

  const office = await getOfficeById(order.officeId);
  let updatedOffice: Office | null = null;
  let logAction = '';

  const ops: Array<{
    type: 'set';
    collection: string;
    id: string;
    data: Record<string, unknown>;
    merge?: boolean;
  }> = [
    {
      type: 'set',
      collection: COLLECTIONS.payments,
      id: updatedOrder.id,
      data: updatedOrder as unknown as Record<string, unknown>,
    },
  ];

  if (office) {
    const { office: norm } = normalizeOfficeQuota(office, nowDate);

    if (effectiveOrderType === 'license') {
      updatedOffice = {
        ...norm,
        status: 'ativo',
        planLabel: 'Licença definitiva (R$ 400)',
        statusReason: 'Pagamento único confirmado via Asaas',
        demoCaseLimit: -1,
        paymentStatus: 'pago',
        paidAt: now,
        receiptCode,
      };
      logAction = `Licença definitiva liberada automaticamente (Recibo ${receiptCode}) — e-mail de confirmação registrado para ${updatedOffice.ownerEmail}`;

      const officeSessions = await db.queryDocs<StoredSessionDoc>(COLLECTIONS.sessions, {
        filters: [{ field: 'officeId', op: '==', value: updatedOffice.id }],
      });
      for (const sess of officeSessions) {
        ops.push({
          type: 'set',
          collection: COLLECTIONS.sessions,
          id: sess.tokenHash,
          data: { isDemoMode: false },
          merge: true,
        });
      }
    } else if (effectiveOrderType === 'audio_pack_60' || effectiveOrderType === 'audio_pack_180') {
      const pkg = ADDON_PACKAGES[effectiveOrderType];
      const creditSeconds =
        order.creditAudioSeconds ?? (pkg.creditAudioMinutes ?? 0) * 60;
      const creditMinutes = Math.round(creditSeconds / 60);
      updatedOffice = {
        ...norm,
        extraAudioSecondsBalance: (norm.extraAudioSecondsBalance ?? 0) + creditSeconds,
      };
      logAction = `Pacote extra +${creditMinutes} min de áudio creditado automaticamente (Recibo ${receiptCode})`;
    } else if (effectiveOrderType === 'quarterly_plan') {
      const currentExpiryMs =
        norm.maintenanceExpiresAt && Date.parse(norm.maintenanceExpiresAt) > nowDate.getTime()
          ? Date.parse(norm.maintenanceExpiresAt)
          : nowDate.getTime();
      const newExpiryIso = new Date(
        currentExpiryMs + MAINTENANCE_DURATION_DAYS * 86_400_000
      ).toISOString();
      updatedOffice = {
        ...norm,
        maintenanceExpiresAt: newExpiryIso,
      };
      logAction = `Manutenção & Expansão Trimestral ativada por ${MAINTENANCE_DURATION_DAYS} dias (até ${new Date(newExpiryIso).toLocaleDateString('pt-BR')}) — Recibo ${receiptCode}`;
    }

    if (updatedOffice) {
      ops.push({
        type: 'set',
        collection: COLLECTIONS.offices,
        id: updatedOffice.id,
        data: updatedOffice as unknown as Record<string, unknown>,
      });
    }
  }

  await db.runBatch(ops);

  if (updatedOffice && logAction) {
    await appendAccessLog({
      officeId: updatedOffice.id,
      userId: 'sistema-asaas',
      userName: 'Sistema de Cobrança (Asaas)',
      action: logAction,
      targetType: 'billing',
      targetId: updatedOrder.id,
      targetLabel: updatedOffice.name,
    });
  }

  return {
    processed: true,
    alreadyPaid: false,
    office: updatedOffice,
    order: updatedOrder,
  };
}

export async function markOrderFailedFromWebhook(params: {
  asaasPaymentId: string;
  eventId: string;
  eventName: string;
}): Promise<void> {
  const order = await findOrderByAsaasPaymentId(params.asaasPaymentId);
  if (!order) return;
  if (order.processedEventIds.includes(params.eventId)) return;

  const updatedOrder: PurchaseOrder = {
    ...order,
    status: order.status === 'pago' ? 'pago' : 'falhou',
    processedEventIds: [...order.processedEventIds, params.eventId],
  };
  await savePurchaseOrder(updatedOrder);

  const isLicense = !order.orderType || order.orderType === 'license';
  if (isLicense) {
    const office = await getOfficeById(order.officeId);
    if (office && office.status !== 'ativo') {
      await updateOffice({ ...office, paymentStatus: 'falhou' });
    }
  }
}

// ---------- Admin Operations (Metadata ONLY — ZERO client narrative access) ----------

export async function getAdminOverview(): Promise<{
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
}> {
  const db = getDb();
  const [allOffices, orders, adminLogs] = await Promise.all([
    db.queryDocs<Office>(COLLECTIONS.offices, {
      orderBy: [{ field: 'createdAt', direction: 'desc' }],
    }),
    db.queryDocs<PurchaseOrder>(COLLECTIONS.payments, {
      orderBy: [{ field: 'createdAt', direction: 'desc' }],
    }),
    db.queryDocs<AdminActionLog>(COLLECTIONS.adminLogs, {
      orderBy: [{ field: 'timestamp', direction: 'desc' }],
      limit: 100,
    }),
  ]);

  const metadata: AdminOfficeMetadata[] = await Promise.all(
    allOffices.map(async (o) => ({
      id: o.id,
      name: o.name,
      ownerEmail: o.ownerEmail,
      status: o.status,
      statusReason: o.statusReason,
      createdAt: o.createdAt,
      lastAccessAt: o.lastAccessAt,
      casesCount: await countCasesByOffice(o.id),
      paymentStatus: o.paymentStatus,
      paidAt: o.paidAt,
      receiptCode: o.receiptCode,
    }))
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
    adminLogs,
  };
}

export async function adminSetOfficeStatus(params: {
  adminEmail: string;
  officeId: string;
  status: OfficeAccountStatus;
  reason: string;
}): Promise<{ office?: Office; error?: string }> {
  const db = getDb();
  const office = await getOfficeById(params.officeId);
  if (!office) {
    return { error: 'Escritório não encontrado.' };
  }
  const now = new Date().toISOString();

  const updatedOffice: Office = {
    ...office,
    status: params.status,
    statusReason: params.reason.trim(),
    planLabel:
      params.status === 'ativo'
        ? 'Licença definitiva (liberação administrativa)'
        : params.status === 'demo'
          ? 'Demonstração gratuita'
          : office.planLabel,
    demoCaseLimit:
      params.status === 'ativo' ? -1 : params.status === 'demo' ? 1 : office.demoCaseLimit,
    receiptCode:
      params.status === 'ativo'
        ? office.receiptCode || `ADM-${office.id.slice(-6).toUpperCase()}`
        : office.receiptCode,
    paidAt: params.status === 'ativo' ? office.paidAt || now : office.paidAt,
  };

  const logEntry: AdminActionLog = {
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
  };

  const ops: Array<
    | { type: 'set'; collection: string; id: string; data: Record<string, unknown>; merge?: boolean }
    | { type: 'delete'; collection: string; id: string }
  > = [
    {
      type: 'set',
      collection: COLLECTIONS.offices,
      id: updatedOffice.id,
      data: updatedOffice as unknown as Record<string, unknown>,
    },
    {
      type: 'set',
      collection: COLLECTIONS.adminLogs,
      id: logEntry.id,
      data: logEntry as unknown as Record<string, unknown>,
    },
  ];

  const officeSessions = await db.queryDocs<StoredSessionDoc>(COLLECTIONS.sessions, {
    filters: [{ field: 'officeId', op: '==', value: office.id }],
  });
  if (params.status === 'bloqueado') {
    for (const sess of officeSessions) {
      ops.push({ type: 'delete', collection: COLLECTIONS.sessions, id: sess.tokenHash });
    }
  } else if (params.status === 'ativo') {
    for (const sess of officeSessions) {
      ops.push({
        type: 'set',
        collection: COLLECTIONS.sessions,
        id: sess.tokenHash,
        data: { isDemoMode: false },
        merge: true,
      });
    }
  }

  await db.runBatch(ops);
  return { office: updatedOffice };
}

// ---------- Encrypted Backup Export (keeps narratives AES-256-GCM encrypted) ----------

export async function exportEncryptedBackupSnapshot(triggeredBy: string): Promise<{
  summary: BackupExportSummary;
  snapshot: Record<string, unknown>;
}> {
  const db = getDb();
  const [
    offices,
    users,
    cases,
    deadlines,
    feeProposals,
    accessLogs,
    payments,
    consentRecords,
    adminLogs,
  ] = await Promise.all([
    db.queryDocs<Office>(COLLECTIONS.offices),
    db.queryDocs<StoredUserDoc>(COLLECTIONS.users),
    db.queryDocs<StoredLegalCaseDoc>(COLLECTIONS.cases), // stays AES-256-GCM encrypted!
    db.queryDocs<ConfirmedDeadline>(COLLECTIONS.deadlines),
    db.queryDocs<FeeProposal>(COLLECTIONS.feeProposals),
    db.queryDocs<AccessLogEntry>(COLLECTIONS.accessLogs),
    db.queryDocs<PurchaseOrder>(COLLECTIONS.payments),
    db.queryDocs<ConsentRecord>(COLLECTIONS.consentRecords),
    db.queryDocs<AdminActionLog>(COLLECTIONS.adminLogs),
  ]);

  const now = new Date().toISOString();
  const backupId = `bkp-${now.slice(0, 10)}-${crypto.randomUUID().slice(0, 6)}`;

  const summary: BackupExportSummary = {
    id: backupId,
    createdAt: now,
    triggeredBy,
    counts: {
      offices: offices.length,
      users: users.length,
      cases: cases.length,
      deadlines: deadlines.length,
      feeProposals: feeProposals.length,
      accessLogs: accessLogs.length,
      payments: payments.length,
      consentRecords: consentRecords.length,
      adminLogs: adminLogs.length,
    },
  };

  const logEntry: AdminActionLog = {
    id: `admlog-${crypto.randomUUID().slice(0, 8)}`,
    adminEmail: triggeredBy,
    officeId: 'system-backup',
    officeName: 'Sistema (Backup Firestore)',
    action: 'Gerou exportação de backup criptografado',
    reason: `ID ${backupId} — ${cases.length} atendimentos (relatos mantidos criptografados AES-256-GCM)`,
    timestamp: now,
  };

  await db.runBatch([
    {
      type: 'set',
      collection: COLLECTIONS.backups,
      id: backupId,
      data: summary as unknown as Record<string, unknown>,
    },
    {
      type: 'set',
      collection: COLLECTIONS.adminLogs,
      id: logEntry.id,
      data: logEntry as unknown as Record<string, unknown>,
    },
  ]);

  // Never include password hashes or active session tokens in downloadable backups
  const sanitizedUsers = users.map(stripPrivateUserFields);

  return {
    summary,
    snapshot: {
      format: 'justriagem-firestore-backup-v1',
      encryptedFieldsNote:
        'encryptedNarrative e encryptedTranscript permanecem cifrados com AES-256-GCM.',
      summary,
      collections: {
        offices,
        users: sanitizedUsers,
        cases,
        deadlines,
        feeProposals,
        accessLogs,
        payments,
        consentRecords,
        adminLogs,
      },
    },
  };
}

export async function listBackupSnapshots(): Promise<BackupExportSummary[]> {
  return getDb().queryDocs<BackupExportSummary>(COLLECTIONS.backups, {
    orderBy: [{ field: 'createdAt', direction: 'desc' }],
    limit: 50,
  });
}

// ---------- Persistent Sessions ----------

export async function getSessionByToken(token: string): Promise<SessionRecord | null> {
  if (!token) return null;
  const tokenHash = sha256Hex(token);
  const doc = await getDb().getDoc<StoredSessionDoc>(COLLECTIONS.sessions, tokenHash);
  if (!doc) return null;
  if (doc.expiresAt && Date.now() > Date.parse(doc.expiresAt)) {
    await getDb().deleteDoc(COLLECTIONS.sessions, tokenHash);
    return null;
  }
  return {
    token,
    userId: doc.userId,
    officeId: doc.officeId,
    isDemoMode: doc.isDemoMode,
    isAdmin: doc.isAdmin,
    createdAt: doc.createdAt,
    expiresAt: doc.expiresAt,
    authProvider: doc.authProvider,
  };
}

export async function revokeSession(token: string): Promise<void> {
  if (!token) return;
  const tokenHash = sha256Hex(token);
  await getDb().deleteDoc(COLLECTIONS.sessions, tokenHash);
}
