import crypto from 'crypto';

export interface EncryptedBlob {
  iv: string;
  tag: string;
  cipherText: string;
}

let cachedKey: Buffer | null = null;
let warnedEphemeral = false;

export function resolveEncryptionKey(): Buffer {
  if (cachedKey) return cachedKey;

  const envKey = process.env.DATA_ENCRYPTION_KEY?.trim();
  if (envKey) {
    cachedKey = crypto.createHash('sha256').update(envKey).digest();
    return cachedKey;
  }

  if (!warnedEphemeral) {
    warnedEphemeral = true;
    console.warn(
      '[JusTriagem Crypto] DATA_ENCRYPTION_KEY não definida no ambiente. Usando chave efêmera apenas em memória nesta sessão — configure DATA_ENCRYPTION_KEY em produção para que os relatos sobrevivam a reinícios.'
    );
  }
  cachedKey = crypto.randomBytes(32);
  return cachedKey;
}

export function encryptText(plain: string, customKey?: Buffer): EncryptedBlob {
  const key = customKey ?? resolveEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    cipherText: encrypted.toString('base64'),
  };
}

export function decryptText(blob: EncryptedBlob, customKey?: Buffer): string {
  const key = customKey ?? resolveEncryptionKey();
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(blob.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(blob.tag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(blob.cipherText, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function isEncryptedBlob(value: unknown): value is EncryptedBlob {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.iv === 'string' &&
    typeof v.tag === 'string' &&
    typeof v.cipherText === 'string'
  );
}

export interface IntegrationEncryptionKeyInfo {
  key: Buffer;
  isExternal: boolean;
  source: 'AVATIX_PAY_ENCRYPTION_KEY' | 'DATA_ENCRYPTION_KEY' | 'ephemeral';
}

export function resolveIntegrationEncryptionKey(): IntegrationEncryptionKeyInfo {
  const dedicated = process.env.AVATIX_PAY_ENCRYPTION_KEY?.trim();
  if (dedicated) {
    return {
      key: crypto.createHash('sha256').update(dedicated).digest(),
      isExternal: true,
      source: 'AVATIX_PAY_ENCRYPTION_KEY',
    };
  }
  const shared = process.env.DATA_ENCRYPTION_KEY?.trim();
  if (shared) {
    return {
      key: crypto.createHash('sha256').update(shared).digest(),
      isExternal: true,
      source: 'DATA_ENCRYPTION_KEY',
    };
  }
  return {
    key: resolveEncryptionKey(),
    isExternal: false,
    source: 'ephemeral',
  };
}

export function maskSecret(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 4) return '••••';
  return `••••••••${trimmed.slice(-4)}`;
}

export function sanitizeSecretError(message: string, secrets: Array<string | null | undefined>): string {
  let safe = message;
  for (const s of secrets) {
    if (s && s.trim().length >= 4) {
      safe = safe.split(s.trim()).join('[OCULTO]');
    }
  }
  return safe;
}
