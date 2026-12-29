import React, { useRef, useState } from 'react';
import {
  Mic,
  Square,
  Upload,
  FileText,
  ShieldCheck,
  ArrowLeft,
  Loader2,
  Check,
  Sparkles,
  BookOpen,
} from 'lucide-react';
import {
  LGPD_TERM_CURRENT,
  type ClientConsent,
  type LegalCase,
  type OfficeUsageSummary,
} from '../types';

interface NewIntakeFlowProps {
  token: string;
  isDemoMode: boolean;
  audioRemainingSeconds?: number;
  onCancel: () => void;
  onCreated: (newCase: LegalCase) => void;
  onDemoLimitReached?: (message: string) => void;
  onOpenPlan?: () => void;
  onUsageUpdated?: (usage: OfficeUsageSummary) => void;
}

const SAMPLE_NARRATIVES = [
  {
    label: 'Trabalhista (rescisão + horas extras)',
    clientName: 'Eduardo Santana Gomes (Fictício)',
    clientPhone: '(11) 99999-0505',
    text: 'Fui demitido na terça passada da Construtora Alfa Engenharia depois de 2 anos como auxiliar técnico. Não me entregaram o termo de rescisão ainda e disseram que só vão pagar no mês que vem. Eu trabalhava quase todo sábado sem registro no ponto, tenho fotos do crachá mas preciso confirmar as datas certas.',
  },
  {
    label: 'Consumidor (voo cancelado)',
    clientName: 'Patrícia Lemos Ribeiro (Fictício)',
    clientPhone: '(21) 99999-0606',
    text: 'Comprei passagem aérea ida e volta para Recife pela ViajarMais Linhas Aéreas e cancelaram meu voo de volta sem aviso, tive que pagar hotel por conta própria e perdi um compromisso de trabalho na segunda-feira. Guardei os recibos do hotel e o e-mail do cancelamento.',
  },
];

export function NewIntakeFlow({
  token,
  isDemoMode,
  audioRemainingSeconds,
  onCancel,
  onCreated,
  onDemoLimitReached,
  onOpenPlan,
  onUsageUpdated,
}: NewIntakeFlowProps) {
  const [step, setStep] = useState<1 | 2>(1);

  // Step 1: Client + Versioned LGPD Consent
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [clientDocumentMasked, setClientDocumentMasked] = useState('');
  const [consentChannel, setConsentChannel] = useState<ClientConsent['channel']>('WhatsApp');
  const [consentPurpose, setConsentPurpose] = useState(LGPD_TERM_CURRENT.purposeDefault);
  const [consentGranted, setConsentGranted] = useState(false);
  const [showTermModal, setShowTermModal] = useState(false);

  // Step 2: Audio or Text
  const [inputMode, setInputMode] = useState<'texto' | 'audio'>('texto');
  const [narrativeText, setNarrativeText] = useState('');
  const [audioFileName, setAudioFileName] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [audioLimitReached, setAudioLimitReached] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const recordingStartRef = useRef<number>(0);

  const handleLoadSample = (sample: (typeof SAMPLE_NARRATIVES)[number]) => {
    setClientName(sample.clientName);
    setClientPhone(sample.clientPhone);
    setClientEmail('cliente.ficticio@exemplo.com.br');
    setClientDocumentMasked('***.321.654-**');
    setConsentGranted(true);
    setNarrativeText(sample.text);
    setInputMode('texto');
    setError(null);
  };

  const detectAudioFileDuration = (file: File): Promise<number> =>
    new Promise((resolve) => {
      try {
        const objectUrl = URL.createObjectURL(file);
        const audioEl = document.createElement('audio');
        audioEl.preload = 'metadata';
        const done = (val: number) => {
          URL.revokeObjectURL(objectUrl);
          resolve(Number.isFinite(val) && val > 0 ? Math.ceil(val) : 0);
        };
        audioEl.onloadedmetadata = () => done(audioEl.duration);
        audioEl.onerror = () => done(0);
        audioEl.src = objectUrl;
      } catch {
        resolve(0);
      }
    });

  const transcribeBase64Audio = async (
    base64Audio: string,
    mimeType: string,
    fileName: string,
    durationSeconds: number
  ) => {
    setError(null);
    setAudioLimitReached(false);
    setTranscribing(true);
    try {
      const res = await fetch('/api/intake/transcribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ base64Audio, mimeType, durationSeconds }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.usage && onUsageUpdated) {
          onUsageUpdated(data.usage as OfficeUsageSummary);
        }
        if (data.code === 'AUDIO_LIMIT_REACHED') {
          setAudioLimitReached(true);
        }
        setError(data.error || 'Falha ao transcrever o áudio.');
        return;
      }
      if (data.usage && onUsageUpdated) {
        onUsageUpdated(data.usage as OfficeUsageSummary);
      }
      setAudioFileName(fileName);
      setNarrativeText(data.transcript || '');
    } catch {
      setError('Erro de conexão ao enviar áudio para transcrição.');
    } finally {
      setTranscribing(false);
    }
  };

  const blobToBase64 = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = String(reader.result || '');
        const commaIdx = result.indexOf(',');
        resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });

  const handleStartRecording = async () => {
    setError(null);
    setAudioLimitReached(false);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Seu navegador não suporta gravação de microfone. Envie um arquivo de áudio ou cole o texto.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (timerRef.current) window.clearInterval(timerRef.current);
        setRecording(false);
        const elapsedSeconds = Math.max(
          1,
          Math.ceil((Date.now() - recordingStartRef.current) / 1000)
        );
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const b64 = await blobToBase64(blob);
        await transcribeBase64Audio(
          b64,
          blob.type || 'audio/webm',
          `gravacao_${new Date().toISOString().slice(11, 19).replace(/:/g, '-')}.webm`,
          elapsedSeconds
        );
      };
      mediaRecorderRef.current = recorder;
      recordingStartRef.current = Date.now();
      recorder.start();
      setRecording(true);
      setRecordingSeconds(0);
      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setError('Permissão de microfone negada ou indisponível neste dispositivo.');
    }
  };

  const handleStopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleAudioFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setError('Arquivo de áudio excede 10 MB.');
      return;
    }
    const [b64, detectedSeconds] = await Promise.all([
      blobToBase64(file),
      detectAudioFileDuration(file),
    ]);
    await transcribeBase64Audio(b64, file.type || 'audio/mp3', file.name, detectedSeconds);
  };

  const handleSubmitCase = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/cases', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          clientName,
          clientPhone,
          clientEmail,
          clientDocumentMasked,
          consentGranted,
          consentChannel,
          consentPurpose,
          inputMode,
          narrativeText,
          audioFileName,
          transcriptText: inputMode === 'audio' ? narrativeText : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.code === 'DEMO_LIMIT_REACHED' && onDemoLimitReached) {
          onDemoLimitReached(
            data.error ||
              'Você atingiu o limite da demonstração gratuita. Libere a licença definitiva sem perder este atendimento.'
          );
          return;
        }
        setError(data.error || 'Erro ao gerar ficha de triagem.');
        return;
      }
      onCreated(data.caseItem as LegalCase);
    } catch {
      setError('Erro de conexão ao gerar ficha de triagem.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto">
      <div className="mb-5 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-2 min-h-[44px] px-3 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 rounded-xl hover:bg-slate-100 transition-colors whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Voltar aos atendimentos</span>
        </button>
        <div className="text-xs text-slate-500 font-mono-tabular">
          Etapa {step} de 2
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-7">
        <div className="mb-6">
          <h2 className="text-xl font-bold text-slate-900">Novo atendimento e triagem</h2>
          <p className="mt-1 text-sm text-slate-600">
            Cadastre o cliente com termo de consentimento LGPD e envie áudio ou texto para estruturar a ficha.
          </p>
        </div>

        {isDemoMode && (
          <div className="mb-6 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-xs font-medium text-slate-700 mb-2">
              Atalhos de demonstração (dados fictícios):
            </div>
            <div className="flex flex-wrap gap-2">
              {SAMPLE_NARRATIVES.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => handleLoadSample(s)}
                  className="min-h-[36px] px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 hover:border-[#162947] hover:text-[#162947] rounded-lg transition-colors whitespace-nowrap"
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {step === 1 ? (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label htmlFor="client-name" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Nome completo do cliente *
                </label>
                <input
                  id="client-name"
                  type="text"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="Digite o nome completo do cliente"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#162947]"
                />
              </div>

              <div>
                <label htmlFor="client-phone" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Telefone / WhatsApp
                </label>
                <input
                  id="client-phone"
                  type="tel"
                  value={clientPhone}
                  onChange={(e) => setClientPhone(e.target.value)}
                  placeholder="DDD + número"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#162947]"
                />
              </div>

              <div>
                <label htmlFor="client-doc" className="block text-sm font-medium text-slate-700 mb-1.5">
                  CPF parcial ou identificador
                </label>
                <input
                  id="client-doc"
                  type="text"
                  value={clientDocumentMasked}
                  onChange={(e) => setClientDocumentMasked(e.target.value)}
                  placeholder="Opcional para conferência"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm font-mono-tabular border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#162947]"
                />
              </div>

              <div>
                <label htmlFor="client-email" className="block text-sm font-medium text-slate-700 mb-1.5">
                  E-mail
                </label>
                <input
                  id="client-email"
                  type="email"
                  value={clientEmail}
                  onChange={(e) => setClientEmail(e.target.value)}
                  placeholder="E-mail de contato do cliente"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#162947]"
                />
              </div>

              <div>
                <label htmlFor="consent-channel" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Canal do consentimento *
                </label>
                <select
                  id="consent-channel"
                  value={consentChannel}
                  onChange={(e) => setConsentChannel(e.target.value as ClientConsent['channel'])}
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#162947]"
                >
                  <option value="WhatsApp">WhatsApp</option>
                  <option value="Presencial">Presencial</option>
                  <option value="Formulário Web">Formulário Web</option>
                  <option value="Telefone">Telefone</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="consent-purpose" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Finalidade informada ao cliente
                </label>
                <input
                  id="consent-purpose"
                  type="text"
                  value={consentPurpose}
                  onChange={(e) => setConsentPurpose(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#162947]"
                />
              </div>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800">
                  Termo LGPD {LGPD_TERM_CURRENT.version} · Vigência{' '}
                  {new Date(`${LGPD_TERM_CURRENT.date}T12:00:00`).toLocaleDateString('pt-BR')}
                </span>
                <button
                  type="button"
                  onClick={() => setShowTermModal(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#162947] hover:underline"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Ler texto completo do termo</span>
                </button>
              </div>

              <label className="flex items-start gap-3 cursor-pointer min-h-[48px]">
                <input
                  type="checkbox"
                  checked={consentGranted}
                  onChange={(e) => setConsentGranted(e.target.checked)}
                  className="mt-0.5 w-5 h-5 rounded border-slate-300 text-[#162947] focus:ring-[#162947]"
                />
                <span className="text-sm text-slate-700 leading-relaxed">
                  <strong className="text-slate-900">Registro obrigatório de consentimento (LGPD):</strong>{' '}
                  Confirmo que o cliente autorizou o tratamento de seus dados conforme o Termo{' '}
                  {LGPD_TERM_CURRENT.version} via <strong>{consentChannel}</strong>, com registro de data e
                  horário.
                </span>
              </label>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                {error}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  if (!clientName.trim()) {
                    setError('Informe o nome do cliente para avançar.');
                    return;
                  }
                  if (!consentGranted) {
                    setError('O envio de áudio ou texto fica bloqueado sem o consentimento LGPD do cliente.');
                    return;
                  }
                  setError(null);
                  setStep(2);
                }}
                className="w-full sm:w-auto min-h-[48px] px-6 py-3 bg-[#162947] hover:bg-[#1E3A63] text-white text-sm font-semibold rounded-xl transition-colors whitespace-nowrap"
              >
                Avançar para envio do relato
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmitCase} className="space-y-5">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <div className="text-sm text-slate-700">
                Cliente: <strong className="text-slate-900">{clientName}</strong> · Consentimento{' '}
                {LGPD_TERM_CURRENT.version}
              </div>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="text-xs font-medium text-[#162947] hover:underline whitespace-nowrap"
              >
                Editar cadastro
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setInputMode('texto')}
                className={`min-h-[44px] px-3 py-2 text-sm font-medium rounded-lg flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
                  inputMode === 'texto'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText className="w-4 h-4" />
                <span>Texto do relato</span>
              </button>
              <button
                type="button"
                onClick={() => setInputMode('audio')}
                className={`min-h-[44px] px-3 py-2 text-sm font-medium rounded-lg flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
                  inputMode === 'audio'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Mic className="w-4 h-4" />
                <span>Áudio / Gravação</span>
              </button>
            </div>

            {inputMode === 'audio' && (
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-4">
                {typeof audioRemainingSeconds === 'number' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <span>
                      Saldo de áudio disponível:{' '}
                      <strong
                        className={`font-mono-tabular ${
                          audioRemainingSeconds <= 0 ? 'text-red-700' : 'text-slate-900'
                        }`}
                      >
                        {Math.floor(audioRemainingSeconds / 60)} min {audioRemainingSeconds % 60}s
                      </strong>
                    </span>
                    {onOpenPlan && (
                      <button
                        type="button"
                        onClick={onOpenPlan}
                        className="font-semibold text-[#162947] hover:underline"
                      >
                        Ver pacotes de áudio
                      </button>
                    )}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-3">
                  {!recording ? (
                    <button
                      type="button"
                      onClick={handleStartRecording}
                      disabled={transcribing}
                      className="flex-1 min-h-[48px] px-4 py-3 bg-[#162947] hover:bg-[#1E3A63] disabled:opacity-60 text-white text-sm font-semibold rounded-xl flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                    >
                      <Mic className="w-4 h-4" />
                      <span>Gravar áudio pelo dispositivo</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleStopRecording}
                      className="flex-1 min-h-[48px] px-4 py-3 bg-red-600 hover:bg-red-700 text-white text-sm font-semibold rounded-xl flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                    >
                      <Square className="w-4 h-4" />
                      <span className="font-mono-tabular">Parar gravação ({recordingSeconds}s)</span>
                    </button>
                  )}

                  <label className="flex-1 min-h-[48px] px-4 py-3 bg-white border border-slate-300 hover:border-slate-400 text-slate-700 text-sm font-medium rounded-xl flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap">
                    <Upload className="w-4 h-4" />
                    <span>Enviar arquivo de áudio</span>
                    <input
                      type="file"
                      accept="audio/*"
                      onChange={handleAudioFileUpload}
                      className="hidden"
                      disabled={transcribing || recording}
                    />
                  </label>
                </div>

                {transcribing && (
                  <div className="flex items-center gap-2 text-xs text-[#162947] font-medium">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Transcrevendo áudio em português do Brasil...</span>
                  </div>
                )}

                {audioFileName && !transcribing && (
                  <div className="flex items-center gap-2 text-xs text-emerald-700 font-medium">
                    <Check className="w-4 h-4" />
                    <span>Áudio transcrito: {audioFileName}</span>
                  </div>
                )}
              </div>
            )}

            <div>
              <label htmlFor="narrative-text" className="block text-sm font-medium text-slate-700 mb-1.5">
                {inputMode === 'audio'
                  ? 'Transcrição do áudio (editável antes de organizar)'
                  : 'Relato desorganizado do cliente'}
              </label>
              <textarea
                id="narrative-text"
                rows={6}
                value={narrativeText}
                onChange={(e) => setNarrativeText(e.target.value)}
                placeholder="Cole a mensagem ou transcreva o relato livre do cliente..."
                className="w-full p-3.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#162947] leading-relaxed"
                required
              />
              <p className="mt-1.5 text-xs text-slate-500">
                Incertezas e dados ausentes serão marcados como &ldquo;a confirmar&rdquo;. Prazos processuais nunca são calculados pela IA.
              </p>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span>{error}</span>
                {audioLimitReached && onOpenPlan && (
                  <button
                    type="button"
                    onClick={onOpenPlan}
                    className="px-3 py-1.5 bg-[#162947] text-white font-semibold rounded-lg whitespace-nowrap self-start sm:self-auto"
                  >
                    Ver pacotes de áudio
                  </button>
                )}
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="min-h-[44px] px-4 py-2.5 border border-slate-300 text-slate-700 text-sm font-medium rounded-xl hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                Voltar
              </button>
              <button
                type="submit"
                disabled={submitting || transcribing || narrativeText.trim().length < 15}
                className="min-h-[48px] px-6 py-3 bg-[#162947] hover:bg-[#1E3A63] disabled:opacity-60 text-white text-sm font-semibold rounded-xl flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Organizando ficha...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Gerar ficha para revisão do advogado</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}

        <div className="mt-6 pt-4 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-500">
          <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0" />
          <span>Consentimento datado e relato protegido com criptografia no servidor.</span>
        </div>
      </div>

      {showTermModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <h3 className="text-base font-bold text-slate-900">
              Termo de Consentimento LGPD ({LGPD_TERM_CURRENT.version})
            </h3>
            <pre className="text-xs text-slate-700 whitespace-pre-wrap font-sans leading-relaxed bg-slate-50 p-4 rounded-xl border border-slate-200">
              {LGPD_TERM_CURRENT.fullText}
            </pre>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowTermModal(false)}
                className="min-h-[42px] px-4 py-2 bg-[#162947] text-white text-xs font-semibold rounded-xl"
              >
                Fechar leitura
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
