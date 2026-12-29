import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { encryptText, decryptText, type EncryptedBlob } from '../src/server/crypto.ts';
import {
  getFirebaseAdminFirestore,
  getFirestoreConfigSummary,
  isFirestorePermissionError,
} from '../src/server/firebaseAdmin.ts';
import { COLLECTIONS, type StoredLegalCaseDoc, type StoredUserDoc } from '../src/server/store.ts';
import type {
  AccessLogEntry,
  AdminActionLog,
  ConfirmedDeadline,
  ConsentRecord,
  FeeProposal,
  LawyerProfile,
  LegalCase,
  Office,
  PurchaseOrder,
} from '../src/types.ts';

interface LegacyStoredCase {
  meta: Omit<LegalCase, 'originalNarrative' | 'transcriptText'>;
  encryptedNarrative: EncryptedBlob;
  encryptedTranscript: EncryptedBlob | null;
}

interface LegacyLawyerCredential {
  profile: LawyerProfile;
  passwordSalt: string;
  passwordHashHex: string;
  totpSecretEnc?: EncryptedBlob;
  passwordClaimed: boolean;
}

interface LegacySessionRecord {
  token: string;
  userId: string;
  officeId: string;
  isDemoMode: boolean;
  isAdmin: boolean;
  createdAt: string;
}

interface LegacySnapshot {
  version: number;
  offices: Office[];
  lawyers: LegacyLawyerCredential[];
  cases: LegacyStoredCase[];
  deadlines: ConfirmedDeadline[];
  feeProposals: FeeProposal[];
  accessLogs: AccessLogEntry[];
  purchaseOrders?: PurchaseOrder[];
  adminLogs?: AdminActionLog[];
  sessions?: LegacySessionRecord[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_FILE = path.join(DATA_DIR, 'justriagem-store.json');
const KEY_FILE = path.join(DATA_DIR, '.local-enc-key');

const isDryRun = process.argv.includes('--dry-run');

function loadLegacyKey(): Buffer | null {
  if (fs.existsSync(KEY_FILE)) {
    const hex = fs.readFileSync(KEY_FILE, 'utf8').trim();
    if (/^[0-9a-f]{64}$/i.test(hex)) {
      return Buffer.from(hex, 'hex');
    }
  }
  return null;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

async function runMigration() {
  const cfg = getFirestoreConfigSummary();
  console.log(
    `[Migração] Destino Firestore: projeto=${cfg.projectId} banco=${cfg.databaseId} região=${cfg.region} modo=${isDryRun ? 'DRY-RUN' : 'ESCRITA REAL'}`
  );

  if (!fs.existsSync(STORE_FILE)) {
    console.log(`[Migração] Nenhum arquivo legado encontrado em ${STORE_FILE}. Nada a migrar.`);
    return;
  }

  const raw = fs.readFileSync(STORE_FILE, 'utf8');
  const snapshot = JSON.parse(raw) as LegacySnapshot;
  const legacyKey = loadLegacyKey();
  const hasTargetEnvKey = Boolean(process.env.DATA_ENCRYPTION_KEY?.trim());
  const targetKey = hasTargetEnvKey
    ? crypto.createHash('sha256').update(process.env.DATA_ENCRYPTION_KEY!.trim()).digest()
    : legacyKey;

  const ops: Array<{ collection: string; id: string; data: Record<string, unknown> }> = [];

  for (const office of snapshot.offices ?? []) {
    ops.push({
      collection: COLLECTIONS.offices,
      id: office.id,
      data: office as unknown as Record<string, unknown>,
    });
  }

  for (const cred of snapshot.lawyers ?? []) {
    const userDoc: StoredUserDoc = {
      ...cred.profile,
      twoFactorEnabled: false,
      authProvider: cred.profile.email === 'comercial@avatix.com.br' ? 'google' : 'password',
      googleUid: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      passwordSalt: cred.passwordSalt ?? '',
      passwordHashHex: cred.passwordHashHex ?? '',
      passwordClaimed: Boolean(cred.passwordClaimed),
    };
    ops.push({
      collection: COLLECTIONS.users,
      id: userDoc.id,
      data: userDoc as unknown as Record<string, unknown>,
    });
  }

  let reEncryptedCount = 0;
  for (const c of snapshot.cases ?? []) {
    let encNarrative = c.encryptedNarrative;
    let encTranscript = c.encryptedTranscript;

    if (legacyKey && targetKey && !legacyKey.equals(targetKey)) {
      const plainNarrative = decryptText(c.encryptedNarrative, legacyKey);
      encNarrative = encryptText(plainNarrative, targetKey);
      if (c.encryptedTranscript) {
        const plainTranscript = decryptText(c.encryptedTranscript, legacyKey);
        encTranscript = encryptText(plainTranscript, targetKey);
      }
      reEncryptedCount++;
    }

    const caseDoc: StoredLegalCaseDoc = {
      ...c.meta,
      encryptedNarrative: encNarrative,
      encryptedTranscript: encTranscript,
    };
    ops.push({
      collection: COLLECTIONS.cases,
      id: caseDoc.id,
      data: caseDoc as unknown as Record<string, unknown>,
    });

    const consentRecord: ConsentRecord = {
      id: `consent-${caseDoc.id}`,
      officeId: caseDoc.officeId,
      caseId: caseDoc.id,
      clientName: caseDoc.clientName,
      granted: caseDoc.consent.granted,
      grantedAt: caseDoc.consent.grantedAt,
      channel: caseDoc.consent.channel,
      purposeSummary: caseDoc.consent.purposeSummary,
      recordedBy: caseDoc.consent.recordedBy,
      termVersion: caseDoc.consent.termVersion,
      termDate: caseDoc.consent.termDate,
    };
    ops.push({
      collection: COLLECTIONS.consentRecords,
      id: consentRecord.id,
      data: consentRecord as unknown as Record<string, unknown>,
    });
  }

  for (const dl of snapshot.deadlines ?? []) {
    ops.push({
      collection: COLLECTIONS.deadlines,
      id: dl.id,
      data: dl as unknown as Record<string, unknown>,
    });
  }

  for (const prop of snapshot.feeProposals ?? []) {
    ops.push({
      collection: COLLECTIONS.feeProposals,
      id: prop.id,
      data: prop as unknown as Record<string, unknown>,
    });
  }

  for (const log of snapshot.accessLogs ?? []) {
    ops.push({
      collection: COLLECTIONS.accessLogs,
      id: log.id,
      data: log as unknown as Record<string, unknown>,
    });
  }

  for (const ord of snapshot.purchaseOrders ?? []) {
    ops.push({
      collection: COLLECTIONS.payments,
      id: ord.id,
      data: ord as unknown as Record<string, unknown>,
    });
  }

  for (const al of snapshot.adminLogs ?? []) {
    ops.push({
      collection: COLLECTIONS.adminLogs,
      id: al.id,
      data: al as unknown as Record<string, unknown>,
    });
  }

  for (const s of snapshot.sessions ?? []) {
    const tokenHash = sha256Hex(s.token);
    ops.push({
      collection: COLLECTIONS.sessions,
      id: tokenHash,
      data: {
        tokenHash,
        userId: s.userId,
        officeId: s.officeId,
        isDemoMode: s.isDemoMode,
        isAdmin: s.isAdmin,
        createdAt: s.createdAt,
        expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        authProvider: 'password',
      },
    });
  }

  const countByCol: Record<string, number> = {};
  for (const op of ops) {
    countByCol[op.collection] = (countByCol[op.collection] ?? 0) + 1;
  }

  console.log('[Migração] Resumo idempotente preparado (merge: true):');
  for (const [col, count] of Object.entries(countByCol)) {
    console.log(`  - ${col}: ${count} documento(s)`);
  }
  console.log(
    `[Migração] Re-criptografia AES-256-GCM: ${reEncryptedCount > 0 ? `${reEncryptedCount} relato(s) re-cifrados com DATA_ENCRYPTION_KEY` : 'mantidos envelopes criptografados existentes'}`
  );

  if (isDryRun) {
    console.log('[Migração] DRY-RUN concluído com sucesso. Nenhum dado foi alterado no Firestore.');
    return;
  }

  const db = getFirebaseAdminFirestore();
  const CHUNK = 400;
  try {
    for (let i = 0; i < ops.length; i += CHUNK) {
      const batch = db.batch();
      for (const op of ops.slice(i, i + CHUNK)) {
        batch.set(db.collection(op.collection).doc(op.id), op.data, { merge: true });
      }
      await batch.commit();
    }
    console.log(`[Migração] CONCLUÍDA: ${ops.length} operações gravadas com merge: true.`);
  } catch (err) {
    if (isFirestorePermissionError(err)) {
      console.error(
        `[Migração] PERMISSION_DENIED ao gravar no Firestore (${cfg.projectId}/${cfg.databaseId}). ` +
          'Conceda o papel roles/datastore.user à conta de serviço executora e rode novamente.'
      );
      process.exitCode = 1;
      return;
    }
    throw err;
  }
}

runMigration().catch((err) => {
  console.error('[Migração] Falha inesperada:', err);
  process.exit(1);
});
