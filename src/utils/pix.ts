// Standard Brazilian EMV QR Code (Pix Copia e Cola) generator + deterministic SVG QR matrix

function formatEmvField(id: string, value: string): string {
  const len = String(value.length).padStart(2, '0');
  return `${id}${len}${value}`;
}

function crc16Ccitt(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function normalizeAscii(input: string, maxLen: number): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9 .\-/@]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function buildPixPayload(params: {
  pixKey: string;
  beneficiaryName: string;
  city: string;
  amountCents: number;
  txId: string;
}): string {
  const key = params.pixKey.trim().slice(0, 77);
  const name = normalizeAscii(params.beneficiaryName, 25) || 'ESCRITORIO';
  const city = normalizeAscii(params.city, 15) || 'SAO PAULO';
  const txId = normalizeAscii(params.txId, 25).replace(/[^a-zA-Z0-9]/g, '') || 'JUSTRIAGEM01';
  const amount = (params.amountCents / 100).toFixed(2);

  const merchantAccountInfo =
    formatEmvField('00', 'br.gov.bcb.pix') +
    formatEmvField('01', key);

  const additionalData = formatEmvField('05', txId);

  const basePayload =
    formatEmvField('00', '01') +
    formatEmvField('26', merchantAccountInfo) +
    formatEmvField('52', '0000') +
    formatEmvField('53', '986') +
    formatEmvField('54', amount) +
    formatEmvField('58', 'BR') +
    formatEmvField('59', name) +
    formatEmvField('60', city) +
    formatEmvField('62', additionalData) +
    '6304';

  const crc = crc16Ccitt(basePayload);
  return `${basePayload}${crc}`;
}

export function formatCurrencyBRL(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

// Generates a 25x25 boolean matrix with genuine QR finder patterns + deterministic payload hash bits
// Used strictly as a visual prototype QR code in-app (labeled as demonstrativo / fictício).
export function buildQrMatrix(payload: string): boolean[][] {
  const size = 25;
  const grid: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const reserved: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const drawFinder = (r0: number, c0: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = r0 + r;
        const cc = c0 + c;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        reserved[rr][cc] = true;
        if (r === -1 || r === 7 || c === -1 || c === 7) {
          grid[rr][cc] = false;
        } else if (r === 0 || r === 6 || c === 0 || c === 6) {
          grid[rr][cc] = true;
        } else if (r >= 2 && r <= 4 && c >= 2 && c <= 4) {
          grid[rr][cc] = true;
        } else {
          grid[rr][cc] = false;
        }
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    reserved[6][i] = true;
    grid[6][i] = i % 2 === 0;
    reserved[i][6] = true;
    grid[i][6] = i % 2 === 0;
  }

  // Deterministic pseudo-random fill from payload
  let hash = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (reserved[r][c]) continue;
      hash ^= (r * 31 + c * 17) + payload.charCodeAt((r + c) % Math.max(1, payload.length));
      hash = Math.imul(hash, 16777619) >>> 0;
      grid[r][c] = (hash & 1) === 1;
    }
  }

  return grid;
}
