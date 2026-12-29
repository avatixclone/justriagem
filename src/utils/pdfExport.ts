import type { ConfirmedDeadline, LegalCase, Office, PurchaseOrder } from '../types';
import { PRODUCT_PRICE_CENTS } from '../types';

// Minimal valid PDF 1.4 generator supporting Latin-1/WinAnsi Portuguese characters without external dependencies

function sanitizePdfText(input: string): string {
  // Replace unsupported Unicode chars (like smart quotes or em-dashes outside WinAnsi) cleanly
  const normalized = input
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/\u00A0/g, ' ');

  let out = '';
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    if (normalized[i] === '\\' || normalized[i] === '(' || normalized[i] === ')') {
      out += `\\${normalized[i]}`;
    } else if (code >= 32 && code <= 255) {
      out += normalized[i];
    } else {
      out += ' ';
    }
  }
  return out;
}

function wrapLines(text: string, maxChars: number): string[] {
  const result: string[] = [];
  for (const rawLine of text.split('\n')) {
    const words = rawLine.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      result.push('');
      continue;
    }
    let current = '';
    for (const w of words) {
      if ((current + ' ' + w).trim().length > maxChars) {
        if (current) result.push(current.trim());
        current = w;
      } else {
        current = `${current} ${w}`.trim();
      }
    }
    if (current) result.push(current.trim());
  }
  return result;
}

function buildPdfBlob(title: string, sections: Array<{ heading: string; lines: string[] }>): Blob {
  const allLines: Array<{ text: string; bold: boolean; size: number }> = [
    { text: title, bold: true, size: 15 },
    { text: `Emitido em ${new Date().toLocaleString('pt-BR')}`, bold: false, size: 9 },
    { text: '', bold: false, size: 10 },
  ];

  for (const sec of sections) {
    allLines.push({ text: sec.heading, bold: true, size: 11 });
    for (const line of sec.lines) {
      for (const wrapped of wrapLines(line, 86)) {
        allLines.push({ text: wrapped, bold: false, size: 10 });
      }
    }
    allLines.push({ text: '', bold: false, size: 8 });
  }

  // Paginate lines (52 lines per A4 page)
  const pages: Array<typeof allLines> = [];
  let currentPage: typeof allLines = [];
  let yCursor = 790;

  for (const item of allLines) {
    const step = item.size + 5;
    if (yCursor - step < 50 && currentPage.length > 0) {
      pages.push(currentPage);
      currentPage = [];
      yCursor = 790;
    }
    currentPage.push(item);
    yCursor -= step;
  }
  if (currentPage.length > 0) pages.push(currentPage);

  // Build PDF objects
  const objects: string[] = [];
  const addObj = (body: string) => {
    objects.push(body);
    return objects.length;
  };

  const fontRegularId = addObj(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
  );
  const fontBoldId = addObj(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'
  );

  const pageIds: number[] = [];
  const pagesPlaceholderIdx = objects.length;
  objects.push(''); // placeholder for /Pages

  for (const pageItems of pages) {
    let stream = 'BT\n';
    let y = 790;
    for (const item of pageItems) {
      const fontRef = item.bold ? '/F2' : '/F1';
      stream += `${fontRef} ${item.size} Tf\n`;
      stream += `1 0 0 1 48 ${y} Tm\n`;
      stream += `(${sanitizePdfText(item.text)}) Tj\n`;
      y -= item.size + 5;
    }
    stream += 'ET\n';

    const contentId = addObj(
      `<< /Length ${stream.length} >>\nstream\n${stream}endstream`
    );
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesPlaceholderIdx + 1} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objects[pagesPlaceholderIdx] = `<< /Type /Pages /Kids [${pageIds
    .map((id) => `${id} 0 R`)
    .join(' ')}] /Count ${pageIds.length} >>`;

  const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesPlaceholderIdx + 1} 0 R >>`);

  // Serialize using Latin-1 byte array so WinAnsi accented chars (ç, ã, é, ó) stay exact
  let pdfStr = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(pdfStr.length);
    pdfStr += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }

  const xrefPos = pdfStr.length;
  pdfStr += `xref\n0 ${objects.length + 1}\n`;
  pdfStr += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdfStr += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdfStr += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;

  const bytes = new Uint8Array(pdfStr.length);
  for (let i = 0; i < pdfStr.length; i++) {
    bytes[i] = pdfStr.charCodeAt(i) & 0xff;
  }

  return new Blob([bytes], { type: 'application/pdf' });
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function downloadIntakeSheetPdf(
  office: Office,
  caseItem: LegalCase,
  deadlines: ConfirmedDeadline[]
) {
  const slug = caseItem.clientName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 32);

  const sections: Array<{ heading: string; lines: string[] }> = [
    {
      heading: 'Escritorio e Identificacao do Atendimento',
      lines: [
        `Escritorio: ${office.name}`,
        `Cliente: ${caseItem.clientName}`,
        `Contato: ${caseItem.clientPhone || 'Nao informado'} | E-mail: ${caseItem.clientEmail || 'Nao informado'} | Documento: ${caseItem.clientDocumentMasked}`,
        `Area juridica: ${caseItem.intakeSheet.area} | Status: ${caseItem.review.reviewed ? `Revisado por ${caseItem.review.reviewedBy} (${caseItem.review.reviewerOab})` : 'Aguardando revisao obrigatoria'}`,
      ],
    },
    {
      heading: 'Resumo da Ficha',
      lines: [caseItem.intakeSheet.summary],
    },
    {
      heading: 'Fatos Extraidos do Relato',
      lines: caseItem.intakeSheet.facts.map(
        (f, i) =>
          `${i + 1}. [${f.status === 'a_confirmar' ? 'A CONFIRMAR' : 'No relato'}] ${f.description}`
      ),
    },
    {
      heading: 'Sugestoes da IA (a confirmar - nao sao fatos)',
      lines:
        (caseItem.intakeSheet.aiSuggestions ?? []).length > 0
          ? (caseItem.intakeSheet.aiSuggestions ?? []).map(
              (s) => `- [Sugestao a confirmar] ${s.text}`
            )
          : ['Nenhuma sugestao adicional registrada.'],
    },
    {
      heading: 'Pontos de Urgencia',
      lines:
        caseItem.intakeSheet.urgencyPoints.length > 0
          ? caseItem.intakeSheet.urgencyPoints.map((u) => `- ${u}`)
          : ['Nenhum ponto de urgencia registrado.'],
    },
    {
      heading: 'Informacoes Faltantes (a confirmar)',
      lines:
        caseItem.intakeSheet.missingInfo.length > 0
          ? caseItem.intakeSheet.missingInfo.map(
              (m) => `- [${m.status === 'resolvido' ? 'Confirmado' : 'A confirmar'}] ${m.label}`
            )
          : ['Nenhuma pendencia aberta.'],
    },
    {
      heading: 'Documentos Necessarios',
      lines:
        caseItem.intakeSheet.requiredDocuments.length > 0
          ? caseItem.intakeSheet.requiredDocuments.map(
              (d) => `- [${d.received ? 'Recebido' : 'Pendente'}] ${d.name}`
            )
          : ['Nenhum documento listado.'],
    },
    {
      heading: 'Prazos Confirmados pelo Advogado',
      lines:
        deadlines.length > 0
          ? deadlines.map(
              (dl) =>
                `- ${dl.dueDate} (${dl.deadlineType === 'processual' ? 'Processual' : 'Interno'}) - ${dl.title} | Resp.: ${dl.assignedToName} | Confirmado por: ${dl.confirmedBy}`
            )
          : ['Nenhum prazo confirmado manualmente.'],
    },
  ];

  const blob = buildPdfBlob('JusTriagem - Ficha de Atendimento Juridico', sections);
  triggerDownload(blob, `ficha-${slug || caseItem.id}.pdf`);
}

export function downloadConsentReceiptPdf(office: Office, caseItem: LegalCase) {
  const slug = caseItem.clientName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 32);

  const blob = buildPdfBlob('JusTriagem - Comprovante de Consentimento LGPD', [
    {
      heading: 'Controlador / Escritorio Responsavel',
      lines: [
        `Escritorio: ${office.name}`,
        `Cidade: ${office.city}`,
      ],
    },
    {
      heading: 'Titular dos Dados',
      lines: [
        `Nome: ${caseItem.clientName}`,
        `Telefone: ${caseItem.clientPhone || 'Nao informado'}`,
        `E-mail: ${caseItem.clientEmail || 'Nao informado'}`,
        `Identificador: ${caseItem.clientDocumentMasked}`,
      ],
    },
    {
      heading: 'Registro do Consentimento',
      lines: [
        `Consentimento concedido: ${caseItem.consent.granted ? 'SIM' : 'NAO'}`,
        `Versao do termo: ${caseItem.consent.termVersion} (vigencia: ${caseItem.consent.termDate})`,
        `Data e horario do aceite: ${new Date(caseItem.consent.grantedAt).toLocaleString('pt-BR')}`,
        `Canal de coleta: ${caseItem.consent.channel}`,
        `Registrado por: ${caseItem.consent.recordedBy}`,
        `Finalidade: ${caseItem.consent.purposeSummary}`,
      ],
    },
    {
      heading: 'Direitos do Titular (LGPD - Lei 13.709/2018)',
      lines: [
        'O titular pode solicitar a qualquer momento a exportacao integral dos seus dados em formato estruturado ou a eliminacao definitiva dos registros vinculados a este atendimento diretamente com o escritorio responsavel.',
      ],
    },
  ]);

  triggerDownload(blob, `consentimento-lgpd-${slug || caseItem.id}.pdf`);
}

export function downloadPurchaseReceiptPdf(office: Office, order?: PurchaseOrder | null) {
  const receiptCode = order?.receiptCode || office.receiptCode || `REC-${office.id.slice(-6).toUpperCase()}`;
  const paidDate = order?.paidAt || office.paidAt || new Date().toISOString();
  const amountText = ((order?.amountCents ?? PRODUCT_PRICE_CENTS) / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
  const isLicense = !order?.orderType || order.orderType === 'license';
  const productLine = isLicense
    ? 'JusTriagem - Licenca Definitiva do Escritorio (1 a 5 usuarios, texto ilimitado, 30 min/mes de audio e 2 backups/mes)'
    : order?.description || 'JusTriagem - Pacote Adicional';
  const billingKindLine = isLicense
    ? `${amountText} (pagamento unico, sem mensalidade)`
    : order?.orderType === 'quarterly_plan'
      ? `${amountText} (expansao trimestral opcional de 90 dias, sem cobranca automatica)`
      : `${amountText} (compra avulsa unica, sem expiracao)`;

  const blob = buildPdfBlob(
    isLicense
      ? 'JusTriagem (AVATIX) - Recibo de Compra de Licenca'
      : 'JusTriagem (AVATIX) - Recibo de Pacote Adicional',
    [
      {
        heading: 'Identificacao do Recibo',
        lines: [
          `Codigo do recibo: ${receiptCode}`,
          `Produto: ${productLine}`,
          `Valor pago: ${billingKindLine}`,
          `Data da confirmacao: ${new Date(paidDate).toLocaleString('pt-BR')}`,
        ],
      },
      {
        heading: 'Dados do Escritorio Licenciado',
        lines: [
          `Escritorio: ${office.name}`,
          `E-mail titular: ${office.ownerEmail}`,
          `CPF/CNPJ informado: ${office.ownerDocument || 'Nao informado'}`,
          `Status da licenca: ${office.status === 'ativo' ? 'Ativa (definitiva)' : office.status}`,
        ],
      },
      {
        heading: 'Fornecedor e Suporte',
        lines: [
          'AVATIX - JusTriagem',
          'Contato comercial e suporte: comercial@avatix.com.br',
          'Aviso: A ferramenta apoia a triagem juridica e nao substitui o(a) advogado(a) nem calcula prazos processuais.',
        ],
      },
    ]
  );

  triggerDownload(blob, `recibo-justriagem-${receiptCode.toLowerCase()}.pdf`);
}
