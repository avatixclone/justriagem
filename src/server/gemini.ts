import { GoogleGenAI } from '@google/genai';
import type { LegalArea, UrgencyLevel } from '../types.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'Chave GEMINI_API_KEY não configurada no servidor. Configure-a em Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getAudioAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'Chave GEMINI_API_KEY não configurada no servidor. Configure-a em Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function transcribeClientAudio(params: {
  base64Audio: string;
  mimeType: string;
}): Promise<{ transcript: string; modelUsed: string }> {
  const audioAi = getAudioAiClient();
  const model = 'gemini-3.5-transcribe';

  const interaction = await audioAi.interactions.create({
    model,
    input: [
      {
        type: 'audio',
        data: params.base64Audio,
        mime_type: params.mimeType,
      },
      {
        type: 'text',
        text: 'Transcreva fielmente este áudio em português do Brasil, mantendo hesitações relevantes, datas, valores e nomes exatamente como ditos pelo cliente, sem inventar palavras.',
      },
    ],
    store: false,
  });

  const transcript = interaction.output_text?.trim();
  if (!transcript) {
    throw new Error('A transcrição retornou vazia. Verifique se o áudio contém fala audível.');
  }

  return {
    transcript,
    modelUsed: model,
  };
}

export interface StructuredIntakeExtraction {
  area: LegalArea;
  urgencyLevel: UrgencyLevel;
  summary: string;
  facts: Array<{
    description: string;
    status: 'confirmado_relato' | 'a_confirmar';
  }>;
  aiSuggestions: Array<{
    text: string;
    category: 'prova_sugerida' | 'duvida_a_confirmar' | 'documento_sugerido';
  }>;
  urgencyPoints: string[];
  missingInfo: string[];
  requiredDocuments: Array<{
    name: string;
    fromNarrative: boolean;
  }>;
  modelUsed: string;
}

const VALID_AREAS: LegalArea[] = [
  'Direito Trabalhista',
  'Direito do Consumidor',
  'Direito de Família',
  'Direito Cível',
  'Direito Previdenciário',
  'A confirmar',
];

export async function structureClientNarrative(
  narrativeText: string
): Promise<StructuredIntakeExtraction> {
  const ai = getAiClient();
  const model = 'gemini-helium';

  const systemInstruction = `Você é um assistente de triagem jurídica para escritórios de advocacia brasileiros.
Sua função é organizar o relato bruto de um cliente em uma ficha editável em português do Brasil, SEPARANDO RIGOROSAMENTE o que foi dito no relato das sugestões da IA.

REGRAS CRÍTICAS E INVIOLÁVEIS:
1. FATOS (facts): só pode conter acontecimentos EXPLICITAMENTE narrados pelo cliente no texto. NUNCA infira nem acrescente provas, comprovantes, leis (CDC/CLT/CC) ou fatos não ditos em "facts".
2. SUGESTÕES DA IA (aiSuggestions): qualquer ponto que você queira sugerir ao advogado (como perguntar se existe comprovante, sugerir checar algo não citado ou levantar hipótese) deve ir EXCLUSIVAMENTE em "aiSuggestions", sempre rotulado como "sugestão a confirmar", NUNCA em "facts".
3. PROIBIÇÃO DE PRAZOS LEGAIS: NUNCA afirme, cite, calcule ou estime prazos legais ou processuais (ex.: PROIBIDO dizer "prazo de 7 dias do CDC", "30 dias", "5 dias úteis", "prescrição de X anos" em qualquer campo). Se o cliente mencionou uma data ou compromisso, apenas transcreva o que ele disse sem interpretar prazo legal.
4. INCERTEZAS: toda informação vaga ou ausente (datas, valores, nomes, protocolos) vai em "missingInfo" terminando com "(a confirmar)".
5. DOCUMENTOS: em "requiredDocuments", marque "fromNarrative: true" apenas se o cliente citou o documento no relato; se for documento sugerido por você para checagem, marque "fromNarrative: false".
6. Nunca redija petições nem cite jurisprudência.`;

  const schema = {
    type: 'object',
    properties: {
      area: {
        type: 'string',
        description:
          'Uma das áreas: "Direito Trabalhista", "Direito do Consumidor", "Direito de Família", "Direito Cível", "Direito Previdenciário" ou "A confirmar".',
      },
      urgencyLevel: {
        type: 'string',
        description: 'Um de: "alta", "media", "normal".',
      },
      summary: {
        type: 'string',
        description:
          'Resumo objetivo do que o cliente relatou em até 2 frases, sem inventar dados nem citar prazos legais.',
      },
      facts: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            description: { type: 'string' },
            status: {
              type: 'string',
              description: '"confirmado_relato" se dito com clareza ou "a_confirmar" se dito de forma vaga.',
            },
          },
          required: ['description', 'status'],
        },
        description: 'Apenas fatos literalmente relatados pelo cliente.',
      },
      aiSuggestions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            text: { type: 'string' },
            category: {
              type: 'string',
              description: '"prova_sugerida", "duvida_a_confirmar" ou "documento_sugerido".',
            },
          },
          required: ['text', 'category'],
        },
        description:
          'Sugestões separadas para conferência do advogado (sem afirmar prazos legais nem fatos).',
      },
      urgencyPoints: {
        type: 'array',
        items: { type: 'string' },
        description: 'Pontos de urgência explicitamente relatados (nunca cite prazos legais).',
      },
      missingInfo: {
        type: 'array',
        items: { type: 'string' },
        description: 'Informações faltantes ou incertas, terminando com "(a confirmar)".',
      },
      requiredDocuments: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            fromNarrative: { type: 'boolean' },
          },
          required: ['name', 'fromNarrative'],
        },
      },
    },
    required: [
      'area',
      'urgencyLevel',
      'summary',
      'facts',
      'aiSuggestions',
      'urgencyPoints',
      'missingInfo',
      'requiredDocuments',
    ],
  };

  const interaction = await ai.interactions.create({
    model,
    input: `Analise o relato abaixo e gere o JSON seguindo estritamente a separação entre fatos ditos e sugestões a confirmar, sem citar prazos legais:\n\n"""\n${narrativeText}\n"""`,
    system_instruction: systemInstruction,
    generation_config: {
      thinking_level: 'low',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema,
    },
    store: false,
  });

  const rawJson = interaction.output_text?.trim();
  if (!rawJson) {
    throw new Error('O modelo não retornou conteúdo estruturado para a ficha.');
  }

  const parsed = JSON.parse(rawJson) as {
    area?: string;
    urgencyLevel?: string;
    summary?: string;
    facts?: Array<{ description?: string; status?: string }>;
    aiSuggestions?: Array<{ text?: string; category?: string }>;
    urgencyPoints?: string[];
    missingInfo?: string[];
    requiredDocuments?: Array<{ name?: string; fromNarrative?: boolean }>;
  };

  const normalizedArea: LegalArea = VALID_AREAS.includes(parsed.area as LegalArea)
    ? (parsed.area as LegalArea)
    : 'A confirmar';

  const normalizedUrgency: UrgencyLevel =
    parsed.urgencyLevel === 'alta' ||
    parsed.urgencyLevel === 'media' ||
    parsed.urgencyLevel === 'normal'
      ? parsed.urgencyLevel
      : 'media';

  return {
    area: normalizedArea,
    urgencyLevel: normalizedUrgency,
    summary: (parsed.summary || 'Relato registrado — revisão obrigatória pendente.').trim(),
    facts: (parsed.facts || [])
      .map((f) => ({
        description: String(f.description || '').trim(),
        status: (f.status === 'a_confirmar' ? 'a_confirmar' : 'confirmado_relato') as
          | 'confirmado_relato'
          | 'a_confirmar',
      }))
      .filter((f) => Boolean(f.description)),
    aiSuggestions: (parsed.aiSuggestions || [])
      .map((s) => {
        const txt = String(s.text || '').trim();
        if (!txt) return null;
        return {
          text: txt.toLowerCase().includes('sugestão') || txt.toLowerCase().includes('a confirmar')
            ? txt
            : `${txt} (sugestão a confirmar)`,
          category:
            s.category === 'prova_sugerida' ||
            s.category === 'duvida_a_confirmar' ||
            s.category === 'documento_sugerido'
              ? s.category
              : ('duvida_a_confirmar' as const),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null),
    urgencyPoints: (parsed.urgencyPoints || []).map((u) => String(u).trim()).filter(Boolean),
    missingInfo: (parsed.missingInfo || [])
      .map((m) => {
        const text = String(m).trim();
        if (!text) return '';
        return text.toLowerCase().includes('a confirmar') ? text : `${text} (a confirmar)`;
      })
      .filter(Boolean),
    requiredDocuments: (parsed.requiredDocuments || [])
      .map((d) => ({
        name: String(d.name || '').trim(),
        fromNarrative: Boolean(d.fromNarrative),
      }))
      .filter((d) => Boolean(d.name)),
    modelUsed: model,
  };
}
