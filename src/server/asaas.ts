import crypto from 'crypto';

export function isAsaasConfigured(): boolean {
  return Boolean(process.env.ASAAS_API_KEY && process.env.ASAAS_API_KEY.trim());
}

function getAsaasBaseUrl(): string {
  const env = (process.env.ASAAS_ENV || 'sandbox').toLowerCase();
  return env === 'production'
    ? 'https://api.asaas.com/api/v3'
    : 'https://sandbox.asaas.com/api/v3';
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
