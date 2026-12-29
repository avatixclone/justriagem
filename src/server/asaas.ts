import crypto from 'crypto';
import type { AsaasEnvironment } from '../types.ts';
import { sanitizeSecretError } from './crypto.ts';

export function isAsaasConfigured(): boolean {
  return Boolean(process.env.ASAAS_API_KEY && process.env.ASAAS_API_KEY.trim());
}

function getAsaasBaseUrl(): string {
  const env = (process.env.ASAAS_ENV || 'sandbox').toLowerCase();
  return env === 'production'
    ? 'https://api.asaas.com/v3'
    : 'https://api-sandbox.asaas.com/v3';
}

function getAsaasHeaders(): Record<string, string> {
  const apiKey = process.env.ASAAS_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'Integração Asaas ainda não configurada. Defina ASAAS_API_KEY e ASAAS_WEBHOOK_TOKEN nas variáveis de ambiente do servidor.'
    );
  }
  return {
    'Content-Type': 'application/json',
    access_token: apiKey,
    'User-Agent': 'JusTriagem-SaaS/1.0',
  };
}

export function verifyAsaasWebhookToken(receivedToken: string | undefined): boolean {
  const expected = process.env.ASAAS_WEBHOOK_TOKEN?.trim();
  if (!expected) {
    return false;
  }
  if (!receivedToken) return false;
  const a = Buffer.from(receivedToken.trim(), 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface AsaasCheckoutResult {
  customerId: string;
  paymentId: string;
  checkoutUrl: string | null;
  pixQrCodeBase64: string | null;
  pixCopyPaste: string | null;
}

export async function createAsaasSinglePaymentCheckout(params: {
  officeId: string;
  officeName: string;
  ownerEmail: string;
  ownerCpfCnpj: string;
  amountCents: number;
  externalReference: string;
  description?: string;
}): Promise<AsaasCheckoutResult> {
  const baseUrl = getAsaasBaseUrl();
  const headers = getAsaasHeaders();

  const cleanDoc = params.ownerCpfCnpj.replace(/\D/g, '');
  if (cleanDoc.length !== 11 && cleanDoc.length !== 14) {
    throw new Error('Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido para emissão da cobrança.');
  }

  // 1. Find or create customer in Asaas
  const searchRes = await fetch(
    `${baseUrl}/customers?cpfCnpj=${encodeURIComponent(cleanDoc)}`,
    { headers }
  );
  if (!searchRes.ok) {
    const errText = await searchRes.text();
    throw new Error(`Erro ao consultar cliente no Asaas (${searchRes.status}): ${errText}`);
  }
  const searchJson = (await searchRes.json()) as { data?: Array<{ id: string }> };
  let customerId = searchJson.data?.[0]?.id ?? '';

  if (!customerId) {
    const custRes = await fetch(`${baseUrl}/customers`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: params.officeName,
        email: params.ownerEmail,
        cpfCnpj: cleanDoc,
        externalReference: params.officeId,
      }),
    });
    const custJson = (await custRes.json()) as { id?: string; errors?: Array<{ description: string }> };
    if (!custRes.ok || !custJson.id) {
      throw new Error(
        custJson.errors?.[0]?.description ||
          `Erro ao criar cliente no Asaas (${custRes.status}).`
      );
    }
    customerId = custJson.id;
  }

  // 2. Create single payment (UNDEFINED lets Asaas checkout offer Pix and Card per account settings)
  const dueDate = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
  const payRes = await fetch(`${baseUrl}/payments`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      customer: customerId,
      billingType: 'UNDEFINED',
      value: Number((params.amountCents / 100).toFixed(2)),
      dueDate,
      description:
        params.description ||
        'JusTriagem — Licença definitiva (pagamento único, sem mensalidade)',
      externalReference: params.externalReference,
    }),
  });

  const payJson = (await payRes.json()) as {
    id?: string;
    invoiceUrl?: string;
    errors?: Array<{ description: string }>;
  };

  if (!payRes.ok || !payJson.id) {
    throw new Error(
      payJson.errors?.[0]?.description ||
        `Erro ao gerar cobrança no Asaas (${payRes.status}).`
    );
  }

  // 3. Attempt to fetch Pix QR Code immediately if available on payment
  let pixQrCodeBase64: string | null = null;
  let pixCopyPaste: string | null = null;
  try {
    const pixRes = await fetch(`${baseUrl}/payments/${payJson.id}/pixQrCode`, { headers });
    if (pixRes.ok) {
      const pixJson = (await pixRes.json()) as {
        encodedImage?: string;
        payload?: string;
      };
      pixQrCodeBase64 = pixJson.encodedImage ?? null;
      pixCopyPaste = pixJson.payload ?? null;
    }
  } catch {
    // Checkout URL still works even if Pix preview endpoint is unavailable
  }

  return {
    customerId,
    paymentId: payJson.id,
    checkoutUrl: payJson.invoiceUrl ?? null,
    pixQrCodeBase64,
    pixCopyPaste,
  };
}

// ---------- Avatix Pay Per-Environment Asaas Client (NO webhook creation in Asaas) ----------

export function getAsaasBaseUrlForEnv(environment: AsaasEnvironment): string {
  return environment === 'production'
    ? 'https://api.asaas.com/v3'
    : 'https://api-sandbox.asaas.com/v3';
}

function buildAsaasHeaders(apiKey: string): Record<string, string> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error('Chave de API do Asaas não configurada para o ambiente selecionado.');
  }
  return {
    'Content-Type': 'application/json',
    access_token: cleanKey,
    'User-Agent': 'JusTriagem-AvatixPay/1.0',
  };
}

export async function testAsaasConnection(params: {
  apiKey: string;
  environment: AsaasEnvironment;
}): Promise<{ ok: boolean; message: string; accountName?: string }> {
  const baseUrl = getAsaasBaseUrlForEnv(params.environment);
  const headers = buildAsaasHeaders(params.apiKey);

  try {
    const res = await fetch(`${baseUrl}/myAccount`, { headers });
    if (res.ok) {
      const json = (await res.json()) as { name?: string; email?: string; commercialInfo?: { companyName?: string } };
      const label =
        json.commercialInfo?.companyName || json.name || json.email || 'Conta Asaas conectada';
      return {
        ok: true,
        accountName: label,
        message: `Conexão validada com sucesso em ${params.environment === 'production' ? 'Produção' : 'Sandbox'} (${label}).`,
      };
    }

    // Fallback check for restricted keys that can list customers
    const fallback = await fetch(`${baseUrl}/customers?limit=1`, { headers });
    if (fallback.ok) {
      return {
        ok: true,
        message: `Conexão validada com sucesso em ${params.environment === 'production' ? 'Produção' : 'Sandbox'} (acesso à API confirmado).`,
      };
    }

    const status = fallback.status === 401 || fallback.status === 403 ? fallback.status : res.status || fallback.status;
    if (status === 401 || status === 403) {
      return {
        ok: false,
        message: `Chave de API rejeitada pelo Asaas (${status}) no ambiente ${params.environment === 'production' ? 'Produção' : 'Sandbox'}. Verifique se a chave pertence a este ambiente.`,
      };
    }
    return {
      ok: false,
      message: `Asaas respondeu HTTP ${status} ao testar a conexão (${baseUrl}).`,
    };
  } catch (err) {
    return {
      ok: false,
      message: sanitizeSecretError(
        err instanceof Error ? `Falha de rede ao consultar Asaas: ${err.message}` : 'Falha de rede ao consultar Asaas.',
        [params.apiKey]
      ),
    };
  }
}

async function ensureAsaasCustomer(params: {
  baseUrl: string;
  headers: Record<string, string>;
  apiKey: string;
  officeId: string;
  officeName: string;
  ownerEmail: string;
  ownerCpfCnpj: string;
}): Promise<string> {
  const cleanDoc = params.ownerCpfCnpj.replace(/\D/g, '');
  if (cleanDoc.length !== 11 && cleanDoc.length !== 14) {
    throw new Error('Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido para emissão da cobrança.');
  }

  const searchRes = await fetch(
    `${params.baseUrl}/customers?cpfCnpj=${encodeURIComponent(cleanDoc)}`,
    { headers: params.headers }
  );
  if (!searchRes.ok) {
    throw new Error(
      sanitizeSecretError(`Erro ao consultar cliente no Asaas (HTTP ${searchRes.status}).`, [
        params.apiKey,
      ])
    );
  }
  const searchJson = (await searchRes.json()) as { data?: Array<{ id: string }> };
  if (searchJson.data?.[0]?.id) {
    return searchJson.data[0].id;
  }

  const custRes = await fetch(`${params.baseUrl}/customers`, {
    method: 'POST',
    headers: params.headers,
    body: JSON.stringify({
      name: params.officeName,
      email: params.ownerEmail,
      cpfCnpj: cleanDoc,
      externalReference: params.officeId,
    }),
  });
  const custJson = (await custRes.json()) as { id?: string; errors?: Array<{ description: string }> };
  if (!custRes.ok || !custJson.id) {
    throw new Error(
      sanitizeSecretError(
        custJson.errors?.[0]?.description || `Erro ao criar cliente no Asaas (HTTP ${custRes.status}).`,
        [params.apiKey]
      )
    );
  }
  return custJson.id;
}

export async function createAsaasPaymentWithConfig(params: {
  apiKey: string;
  environment: AsaasEnvironment;
  officeId: string;
  officeName: string;
  ownerEmail: string;
  ownerCpfCnpj: string;
  amountCents: number;
  externalReference: string; // JUSTRIAGEM|ID_INTERNO
  description: string;
}): Promise<AsaasCheckoutResult> {
  const baseUrl = getAsaasBaseUrlForEnv(params.environment);
  const headers = buildAsaasHeaders(params.apiKey);

  const customerId = await ensureAsaasCustomer({
    baseUrl,
    headers,
    apiKey: params.apiKey,
    officeId: params.officeId,
    officeName: params.officeName,
    ownerEmail: params.ownerEmail,
    ownerCpfCnpj: params.ownerCpfCnpj,
  });

  // Never create webhooks directly in Asaas — Avatix Pay routes webhooks centrally.
  const dueDate = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
  const payRes = await fetch(`${baseUrl}/payments`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      customer: customerId,
      billingType: 'UNDEFINED',
      value: Number((params.amountCents / 100).toFixed(2)),
      dueDate,
      description: params.description,
      externalReference: params.externalReference,
    }),
  });

  const payJson = (await payRes.json()) as {
    id?: string;
    invoiceUrl?: string;
    errors?: Array<{ description: string }>;
  };
  if (!payRes.ok || !payJson.id) {
    throw new Error(
      sanitizeSecretError(
        payJson.errors?.[0]?.description || `Erro ao gerar cobrança no Asaas (HTTP ${payRes.status}).`,
        [params.apiKey]
      )
    );
  }

  let pixQrCodeBase64: string | null = null;
  let pixCopyPaste: string | null = null;
  try {
    const pixRes = await fetch(`${baseUrl}/payments/${encodeURIComponent(payJson.id)}/pixQrCode`, {
      headers,
    });
    if (pixRes.ok) {
      const pixJson = (await pixRes.json()) as { encodedImage?: string; payload?: string };
      pixQrCodeBase64 = pixJson.encodedImage ?? null;
      pixCopyPaste = pixJson.payload ?? null;
    }
  } catch {
    // Checkout URL remains valid without Pix QR preview
  }

  return {
    customerId,
    paymentId: payJson.id,
    checkoutUrl: payJson.invoiceUrl ?? null,
    pixQrCodeBase64,
    pixCopyPaste,
  };
}

export interface AsaasSubscriptionResult {
  customerId: string;
  subscriptionId: string;
  status: string;
  nextDueDate: string;
  cycle: string;
}

export async function createAsaasSubscriptionWithConfig(params: {
  apiKey: string;
  environment: AsaasEnvironment;
  officeId: string;
  officeName: string;
  ownerEmail: string;
  ownerCpfCnpj: string;
  valueCents: number;
  cycle: 'MONTHLY' | 'QUARTERLY' | 'SEMIANNUALLY' | 'YEARLY';
  externalReference: string; // JUSTRIAGEM|ID_INTERNO
  description: string;
}): Promise<AsaasSubscriptionResult> {
  const baseUrl = getAsaasBaseUrlForEnv(params.environment);
  const headers = buildAsaasHeaders(params.apiKey);

  const customerId = await ensureAsaasCustomer({
    baseUrl,
    headers,
    apiKey: params.apiKey,
    officeId: params.officeId,
    officeName: params.officeName,
    ownerEmail: params.ownerEmail,
    ownerCpfCnpj: params.ownerCpfCnpj,
  });

  // Never create webhooks directly in Asaas — Avatix Pay routes webhooks centrally.
  const nextDueDate = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const subRes = await fetch(`${baseUrl}/subscriptions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      customer: customerId,
      billingType: 'UNDEFINED',
      value: Number((params.valueCents / 100).toFixed(2)),
      nextDueDate,
      cycle: params.cycle,
      description: params.description,
      externalReference: params.externalReference,
    }),
  });
  const subJson = (await subRes.json()) as {
    id?: string;
    status?: string;
    nextDueDate?: string;
    cycle?: string;
    errors?: Array<{ description: string }>;
  };
  if (!subRes.ok || !subJson.id) {
    throw new Error(
      sanitizeSecretError(
        subJson.errors?.[0]?.description ||
          `Erro ao criar assinatura no Asaas (HTTP ${subRes.status}).`,
        [params.apiKey]
      )
    );
  }
  return {
    customerId,
    subscriptionId: subJson.id,
    status: subJson.status || 'ACTIVE',
    nextDueDate: subJson.nextDueDate || nextDueDate,
    cycle: subJson.cycle || params.cycle,
  };
}

export interface VerifiedAsaasPayment {
  id: string;
  customer: string;
  value: number;
  status: string;
  externalReference: string | null;
  subscription: string | null;
  billingType: string | null;
  dateCreated: string | null;
}

export async function fetchAsaasPaymentById(params: {
  apiKey: string;
  environment: AsaasEnvironment;
  paymentId: string;
}): Promise<VerifiedAsaasPayment> {
  const baseUrl = getAsaasBaseUrlForEnv(params.environment);
  const headers = buildAsaasHeaders(params.apiKey);

  const res = await fetch(`${baseUrl}/payments/${encodeURIComponent(params.paymentId)}`, {
    headers,
  });
  if (!res.ok) {
    throw new Error(
      sanitizeSecretError(`Falha ao confirmar cobrança ${params.paymentId} no Asaas (HTTP ${res.status}).`, [
        params.apiKey,
      ])
    );
  }
  const json = (await res.json()) as {
    id?: string;
    customer?: string;
    value?: number;
    status?: string;
    externalReference?: string | null;
    subscription?: string | null;
    billingType?: string | null;
    dateCreated?: string | null;
  };
  if (!json.id || typeof json.value !== 'number' || !json.status || !json.customer) {
    throw new Error(`Resposta incompleta do Asaas ao consultar cobrança ${params.paymentId}.`);
  }
  return {
    id: json.id,
    customer: json.customer,
    value: json.value,
    status: json.status,
    externalReference: json.externalReference ?? null,
    subscription: json.subscription ?? null,
    billingType: json.billingType ?? null,
    dateCreated: json.dateCreated ?? null,
  };
}

export interface VerifiedAsaasSubscription {
  id: string;
  customer: string;
  value: number;
  status: string;
  cycle: string;
  externalReference: string | null;
}

export async function fetchAsaasSubscriptionById(params: {
  apiKey: string;
  environment: AsaasEnvironment;
  subscriptionId: string;
}): Promise<VerifiedAsaasSubscription> {
  const baseUrl = getAsaasBaseUrlForEnv(params.environment);
  const headers = buildAsaasHeaders(params.apiKey);

  const res = await fetch(`${baseUrl}/subscriptions/${encodeURIComponent(params.subscriptionId)}`, {
    headers,
  });
  if (!res.ok) {
    throw new Error(
      sanitizeSecretError(
        `Falha ao confirmar assinatura ${params.subscriptionId} no Asaas (HTTP ${res.status}).`,
        [params.apiKey]
      )
    );
  }
  const json = (await res.json()) as {
    id?: string;
    customer?: string;
    value?: number;
    status?: string;
    cycle?: string;
    externalReference?: string | null;
  };
  if (!json.id || !json.status) {
    throw new Error(`Resposta incompleta do Asaas ao consultar assinatura ${params.subscriptionId}.`);
  }
  return {
    id: json.id,
    customer: json.customer ?? '',
    value: typeof json.value === 'number' ? json.value : 0,
    status: json.status,
    cycle: json.cycle ?? 'QUARTERLY',
    externalReference: json.externalReference ?? null,
  };
}

