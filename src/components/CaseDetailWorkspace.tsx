import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  FileCheck2,
  FileWarning,
  Lock,
  Paperclip,
  Plus,
  QrCode,
  Save,
  ShieldAlert,
  Trash2,
  UserCheck,
  Check,
} from 'lucide-react';
import type {
  CaseAttachment,
  ConfirmedDeadline,
  FeeProposal,
  IntakeSheet,
  LawyerProfile,
  LegalArea,
  LegalCase,
  Office,
  ReviewChecklist,
  UrgencyLevel,
} from '../types';
import { formatCurrencyBRL } from '../utils/pix';
import { downloadConsentReceiptPdf, downloadIntakeSheetPdf } from '../utils/pdfExport';
import { PixQrSvg } from './PixQrSvg';

interface CaseDetailWorkspaceProps {
  token: string;
  office: Office;
  currentUser: LawyerProfile;
  officeMembers: LawyerProfile[];
  caseItem: LegalCase;
  caseDeadlines: ConfirmedDeadline[];
  caseProposals: FeeProposal[];
  onBack: () => void;
  onCaseUpdated: (updated: LegalCase) => void;
  onCaseDeleted: (deletedId: string) => void;
  onDeadlineCreated: (dl: ConfirmedDeadline) => void;
  onDeadlineUpdated: (dl: ConfirmedDeadline) => void;
  onProposalCreated: (prop: FeeProposal, updatedCase: LegalCase) => void;
  onProposalPaid: (prop: FeeProposal, updatedCase: LegalCase | null) => void;
}

const LEGAL_AREAS: LegalArea[] = [
  'Direito Trabalhista',
  'Direito do Consumidor',
  'Direito de Família',
  'Direito Cível',
  'Direito Previdenciário',
  'A confirmar',
];

function computeDaysUntil(dueDate: string): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [y, m, d] = dueDate.split('-').map(Number);
  const target = new Date(y, (m || 1) - 1, d || 1);
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}

export function CaseDetailWorkspace({
  token,
  office,
  currentUser,
  officeMembers,
  caseItem,
  caseDeadlines,
  caseProposals,
  onBack,
  onCaseUpdated,
  onCaseDeleted,
  onDeadlineCreated,
  onDeadlineUpdated,
  onProposalCreated,
  onProposalPaid,
}: CaseDetailWorkspaceProps) {
  const [mobileSection, setMobileSection] = useState<'ficha' | 'relato' | 'prazos' | 'honorarios'>('ficha');
  const [narrativeRevealed, setNarrativeRevealed] = useState(false);
  const [narrativeAuditLogged, setNarrativeAuditLogged] = useState(false);

  const [sheet, setSheet] = useState<IntakeSheet>(caseItem.intakeSheet);
  const [reviewNotes, setReviewNotes] = useState<string>(caseItem.review.notes);
  const [checklist, setChecklist] = useState<ReviewChecklist>(
    caseItem.review.checklist ?? {
      factsChecked: false,
      uncertaintiesHandled: false,
      docsChecked: false,
    }
  );
  const [dirty, setDirty] = useState(false);
  const [savingSheet, setSavingSheet] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saved' | 'error'>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [confirmingReview, setConfirmingReview] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Add item inputs
  const [newFactText, setNewFactText] = useState('');
  const [newMissingText, setNewMissingText] = useState('');
  const [newDocText, setNewDocText] = useState('');
  const [uploadingAttachment, setUploadingAttachment] = useState(false);

  // Deadline form (starts BLANK — no default date)
  const [dlTitle, setDlTitle] = useState('');
  const [dlDate, setDlDate] = useState('');
  const [dlType, setDlType] = useState<'processual' | 'interno'>('interno');
  const [dlAssigneeId, setDlAssigneeId] = useState(currentUser.id);
  const [dlEmailNotify, setDlEmailNotify] = useState(true);
  const [dlSourceNote, setDlSourceNote] = useState('');
  const [savingDeadline, setSavingDeadline] = useState(false);

  // Fee proposal form (starts COMPLETELY BLANK — no default values)
  const [amountReais, setAmountReais] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('');
  const [scopeSummary, setScopeSummary] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [pendingProposalSummary, setPendingProposalSummary] = useState<{
    amountCents: number;
    paymentTerms: string;
    scopeSummary: string;
    validUntil: string;
  } | null>(null);
  const [creatingProposal, setCreatingProposal] = useState(false);
  const [copiedPixId, setCopiedPixId] = useState<string | null>(null);
  const [paymentNoteInput, setPaymentNoteInput] = useState<Record<string, string>>({});
  const [markingPaidId, setMarkingPaidId] = useState<string | null>(null);

  // LGPD delete confirmation modal
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setSheet(caseItem.intakeSheet);
    setReviewNotes(caseItem.review.notes);
    setChecklist(
      caseItem.review.checklist ?? {
        factsChecked: false,
        uncertaintiesHandled: false,
        docsChecked: false,
      }
    );
    setDirty(false);
    setNarrativeRevealed(false);
    setNarrativeAuditLogged(false);
  }, [caseItem.id]);

  const showToast = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 3500);
  };

  const recordNarrativeOpen = () => {
    setNarrativeRevealed(true);
    if (!narrativeAuditLogged) {
      setNarrativeAuditLogged(true);
      fetch(`/api/cases/${caseItem.id}/audit-view`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
  };

  const handleMobileTabChange = (tab: 'ficha' | 'relato' | 'prazos' | 'honorarios') => {
    setMobileSection(tab);
    if (tab === 'relato') {
      recordNarrativeOpen();
    }
  };

  const handleSaveSheet = async (overrideSheet?: IntakeSheet) => {
    setError(null);
    setSavingSheet(true);
    try {
      const res = await fetch(`/api/cases/${caseItem.id}/sheet`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ intakeSheet: overrideSheet ?? sheet, reviewNotes }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSaveState('error');
        setError(data.error || 'Não salvo — tente de novo.');
        return;
      }
      onCaseUpdated(data.caseItem as LegalCase);
      setDirty(false);
      setSaveState('saved');
      setLastSavedAt(
        new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
      );
      showToast('Alterações da ficha salvas.');
    } catch {
      setSaveState('error');
      setError('Não salvo — tente de novo.');
    } finally {
      setSavingSheet(false);
    }
  };

  const handleToggleDocumentReceived = async (idx: number) => {
    const nextDocs = [...sheet.requiredDocuments];
    nextDocs[idx] = { ...nextDocs[idx], received: !nextDocs[idx].received };
    const nextSheet = { ...sheet, requiredDocuments: nextDocs };
    setSheet(nextSheet);
    await handleSaveSheet(nextSheet);
  };

  const handleUploadAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      setError('O documento anexado deve ter no máximo 4 MB.');
      return;
    }
    setError(null);
    setUploadingAttachment(true);
    try {
      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const str = String(reader.result || '');
          const idx = str.indexOf(',');
          resolve(idx >= 0 ? str.slice(idx + 1) : str);
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const res = await fetch(`/api/cases/${caseItem.id}/attachments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          sizeBytes: file.size,
          dataBase64,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Erro ao anexar documento.');
        return;
      }
      onCaseUpdated(data.caseItem as LegalCase);
      showToast(`Documento "${file.name}" anexado.`);
    } catch {
      setError('Erro de conexão ao anexar documento.');
    } finally {
      setUploadingAttachment(false);
    }
  };

  const handleDownloadAttachment = (att: CaseAttachment) => {
    const link = document.createElement('a');
    link.href = `data:${att.mimeType};base64,${att.dataBase64}`;
    link.download = att.fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleRemoveAttachment = async (attId: string) => {
    setError(null);
    try {
      const res = await fetch(`/api/cases/${caseItem.id}/attachments/${attId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Falha ao remover anexo.');
        return;
      }
      onCaseUpdated(data.caseItem as LegalCase);
      showToast('Anexo removido.');
    } catch {
      setError('Erro de rede ao remover anexo.');
    }
  };

  const checklistComplete =
    checklist.factsChecked && checklist.uncertaintiesHandled && checklist.docsChecked;

  const handleConfirmReview = async () => {
    if (!checklistComplete) {
      setError('Marque os 3 itens do checklist obrigatório antes de confirmar a revisão.');
      return;
    }
    setError(null);
    setConfirmingReview(true);
    try {
      if (dirty) {
        const saveRes = await fetch(`/api/cases/${caseItem.id}/sheet`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ intakeSheet: sheet, reviewNotes }),
        });
        if (!saveRes.ok) {
          const d = await saveRes.json();
          setError(d.error || 'Falha ao salvar ficha antes da confirmação.');
          setConfirmingReview(false);
          return;
        }
      }

      const res = await fetch(`/api/cases/${caseItem.id}/confirm-review`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ notes: reviewNotes, checklist }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Não foi possível confirmar a revisão.');
        return;
      }
      onCaseUpdated(data.caseItem as LegalCase);
      setDirty(false);
      showToast('Revisão obrigatória confirmada pelo advogado.');
    } catch {
      setError('Erro de rede ao confirmar revisão.');
    } finally {
      setConfirmingReview(false);
    }
  };

  const handleCreateDeadline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dlTitle.trim() || !dlDate) {
      setError('Informe a descrição e selecione manualmente a data do prazo.');
      return;
    }
    setError(null);
    setSavingDeadline(true);
    try {
      const res = await fetch('/api/deadlines', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          caseId: caseItem.id,
          title: dlTitle.trim(),
          dueDate: dlDate,
          deadlineType: dlType,
          assignedToId: dlAssigneeId,
          emailNotify: dlEmailNotify,
          sourceNote: dlSourceNote.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Falha ao registrar prazo.');
        return;
      }
      onDeadlineCreated(data.deadline as ConfirmedDeadline);
      setDlTitle('');
      setDlDate('');
      setDlSourceNote('');
      showToast('Prazo confirmado com alertas programados (7, 3 e 1 dia).');
    } catch {
      setError('Erro de rede ao registrar prazo.');
    } finally {
      setSavingDeadline(false);
    }
  };

  const handleToggleDeadlineComplete = async (dl: ConfirmedDeadline) => {
    try {
      const res = await fetch(`/api/deadlines/${dl.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ completed: !dl.completed }),
      });
      const data = await res.json();
      if (res.ok) {
        onDeadlineUpdated(data.deadline as ConfirmedDeadline);
      }
    } catch {
      setError('Erro ao atualizar prazo.');
    }
  };

  const parseBrlToCents = (raw: string): number => {
    const cleaned = raw.replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.');
    const val = Number.parseFloat(cleaned);
    return Number.isFinite(val) ? Math.round(val * 100) : 0;
  };

  const handleReviewProposalStep = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const amountCents = parseBrlToCents(amountReais);
    if (amountCents < 1000) {
      setError('Informe o valor dos honorários (mínimo R$ 10,00).');
      return;
    }
    if (!paymentTerms.trim() || !scopeSummary.trim() || !validUntil) {
      setError('Preencha valor, condições, escopo e data de validade da proposta.');
      return;
    }
    setPendingProposalSummary({
      amountCents,
      paymentTerms: paymentTerms.trim(),
      scopeSummary: scopeSummary.trim(),
      validUntil,
    });
  };

  const handleConfirmGenerateProposal = async () => {
    if (!pendingProposalSummary) return;
    setError(null);
    setCreatingProposal(true);
    try {
      const res = await fetch('/api/proposals', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          caseId: caseItem.id,
          ...pendingProposalSummary,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Erro ao gerar proposta de honorários.');
        return;
      }
      onProposalCreated(data.proposal as FeeProposal, data.caseItem as LegalCase);
      setPendingProposalSummary(null);
      setAmountReais('');
      setPaymentTerms('');
      setScopeSummary('');
      setValidUntil('');
      showToast('Proposta de honorários e cobrança Pix geradas.');
    } catch {
      setError('Erro de rede ao gerar proposta.');
    } finally {
      setCreatingProposal(false);
    }
  };

  const handleMarkPaid = async (proposalId: string) => {
    const note = (paymentNoteInput[proposalId] ?? '').trim();
    if (note.length < 5) {
      setError('Informe a observação ou número do comprovante para registrar a baixa manual.');
      return;
    }
    setError(null);
    setMarkingPaidId(proposalId);
    try {
      const res = await fetch(`/api/proposals/${proposalId}/mark-paid`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ paymentNote: note }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Erro ao registrar pagamento.');
        return;
      }
      onProposalPaid(data.proposal as FeeProposal, data.caseItem as LegalCase | null);
      showToast('Pagamento Pix registrado manualmente.');
    } catch {
      setError('Erro de rede ao registrar pagamento.');
    } finally {
      setMarkingPaidId(null);
    }
  };

  const handleCopyPix = async (proposal: FeeProposal) => {
    try {
      await navigator.clipboard.writeText(proposal.pixPayload);
      setCopiedPixId(proposal.id);
      window.setTimeout(() => setCopiedPixId(null), 2500);
    } catch {
      setError('Não foi possível copiar automaticamente. Selecione o código Pix manualmente.');
    }
  };

  const handleExportLgpdJson = async () => {
    setError(null);
    try {
      const res = await fetch(`/api/cases/${caseItem.id}/export`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        setError('Erro ao exportar pacote de dados LGPD.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `lgpd-${caseItem.id}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Exportação JSON LGPD concluída.');
    } catch {
      setError('Falha ao baixar arquivo JSON.');
    }
  };

  const handleDeleteCase = async () => {
    setDeleting(true);
    setError(null);
    try {
      const res = await fetch(`/api/cases/${caseItem.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const d = await res.json();
        setError(d.error || 'Não foi possível excluir os dados.');
        setDeleting(false);
        return;
      }
      setShowDeleteModal(false);
      onCaseDeleted(caseItem.id);
    } catch {
      setError('Erro de rede ao excluir atendimento.');
      setDeleting(false);
    }
  };

  const statusLabel =
    caseItem.status === 'aguardando_revisao'
      ? 'Aguardando revisão obrigatória'
      : caseItem.status === 'revisado'
        ? 'Revisado pelo advogado'
        : caseItem.status === 'proposta_enviada'
          ? 'Proposta Pix enviada'
          : 'Honorários pagos';

  const docsReceivedCount = sheet.requiredDocuments.filter((d) => d.received).length;

  return (
    <div className="space-y-6 pb-8">
      {/* Top Action Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 min-h-[44px] px-3 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 rounded-xl hover:bg-slate-100 self-start transition-colors whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Todos os atendimentos</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => downloadIntakeSheetPdf(office, caseItem, caseDeadlines)}
            className="min-h-[40px] px-3.5 py-2 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exportar ficha (PDF)</span>
          </button>
          <button
            type="button"
            onClick={() => downloadConsentReceiptPdf(office, caseItem)}
            className="min-h-[40px] px-3.5 py-2 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            <span>Comprovante LGPD (PDF)</span>
          </button>
          <button
            type="button"
            onClick={handleExportLgpdJson}
            className="min-h-[40px] px-3.5 py-2 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Dados JSON</span>
          </button>
          <button
            type="button"
            onClick={() => setShowDeleteModal(true)}
            disabled={currentUser.role !== 'Titular'}
            title={
              currentUser.role !== 'Titular'
                ? 'Apenas sócios titulares podem excluir clientes'
                : 'Excluir dados do cliente'
            }
            className="min-h-[40px] px-3.5 py-2 text-xs font-medium border border-red-200 bg-white hover:bg-red-50 disabled:opacity-45 text-red-700 rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Excluir cliente</span>
          </button>
        </div>
      </div>

      {/* Header Summary Card (NO review bypass button here — review lives exclusively in Ficha tab) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>{sheet.area}</span>
              <span aria-hidden="true">·</span>
              <span>
                Consentimento {caseItem.consent.termVersion} ({caseItem.consent.channel})
              </span>
              <span aria-hidden="true">·</span>
              <span>Dados protegidos</span>
            </div>
            <h1 className="mt-1.5 text-xl sm:text-2xl font-bold text-slate-900">
              {caseItem.clientName}
            </h1>
            <div className="mt-1 text-xs sm:text-sm text-slate-600 font-mono-tabular">
              {caseItem.clientPhone || 'Sem telefone'} · {caseItem.clientDocumentMasked} · {statusLabel}
            </div>
          </div>

          {caseItem.review.reviewed ? (
            <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2 self-start lg:self-center">
              <UserCheck className="w-4 h-4 shrink-0" />
              <div>
                <div className="font-semibold">Revisão confirmada</div>
                <div className="text-emerald-700">
                  {caseItem.review.reviewedBy} ·{' '}
                  {caseItem.review.reviewedAt
                    ? new Date(caseItem.review.reviewedAt).toLocaleString('pt-BR')
                    : ''}
                </div>
              </div>
            </div>
          ) : (
            <div className="px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium self-start lg:self-center">
              Revisão pendente — conclua o checklist na Ficha de atendimento
            </div>
          )}
        </div>
      </div>

      {feedback && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Mobile Segmented Switcher */}
      <div className="lg:hidden grid grid-cols-4 gap-1 p-1 bg-slate-200/70 rounded-xl">
        {(
          [
            ['ficha', 'Ficha'],
            ['relato', 'Original'],
            ['prazos', `Prazos (${caseDeadlines.length})`],
            ['honorarios', 'Pix'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => handleMobileTabChange(key)}
            className={`min-h-[40px] px-2 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              mobileSection === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Desktop 2-column comparison (Original Narrative + Editable Sheet) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Original Narrative Column (explicit reveal so audit logs only record actual opens) */}
        <section
          className={`lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 space-y-4 ${
            mobileSection === 'relato' ? 'block' : 'hidden lg:block'
          }`}
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Relato original do cliente</h2>
              <p className="text-xs text-slate-500">
                {caseItem.inputMode === 'audio'
                  ? `Transcrição literal de áudio (${caseItem.audioFileName || 'gravação'})`
                  : 'Texto bruto enviado na triagem'}
              </p>
            </div>
            <Lock className="w-4 h-4 text-slate-400 shrink-0" />
          </div>

          {!narrativeRevealed ? (
            <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 text-center space-y-3">
              <p className="text-xs text-slate-600 leading-relaxed">
                O relato original fica protegido até que você abra para conferência. Cada abertura é
                registrada no histórico de acessos.
              </p>
              <button
                type="button"
                onClick={recordNarrativeOpen}
                className="min-h-[42px] px-4 py-2 bg-white border border-slate-300 hover:border-[#162947] text-xs font-semibold text-slate-800 rounded-xl inline-flex items-center gap-2"
              >
                <Eye className="w-4 h-4" />
                <span>Abrir relato original para conferência</span>
              </button>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
              {caseItem.originalNarrative}
            </div>
          )}

          <div className="pt-2 border-t border-slate-100 space-y-1.5 text-xs text-slate-600">
            <div>
              <strong className="text-slate-800">Consentimento LGPD ({caseItem.consent.termVersion}):</strong>{' '}
              registrado em{' '}
              <span className="font-mono-tabular">
                {new Date(caseItem.consent.grantedAt).toLocaleString('pt-BR')}
              </span>{' '}
              via {caseItem.consent.channel}
            </div>
            <div>
              <strong className="text-slate-800">Finalidade:</strong> {caseItem.consent.purposeSummary}
            </div>
          </div>

          {/* Client Attachments inside Case */}
          <div className="pt-3 border-t border-slate-100 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-semibold text-slate-900">
                Documentos anexados ({caseItem.attachments?.length ?? 0})
              </div>
              <label className="min-h-[36px] px-3 py-1.5 border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 rounded-lg inline-flex items-center gap-1.5 cursor-pointer">
                <Paperclip className="w-3.5 h-3.5" />
                <span>{uploadingAttachment ? 'Anexando...' : 'Anexar arquivo'}</span>
                <input
                  type="file"
                  onChange={handleUploadAttachment}
                  disabled={uploadingAttachment}
                  className="hidden"
                />
              </label>
            </div>

            {!caseItem.attachments || caseItem.attachments.length === 0 ? (
              <p className="text-xs text-slate-500">
                Nenhum documento anexado pelo escritório para este cliente.
              </p>
            ) : (
              <div className="space-y-2">
                {caseItem.attachments.map((att) => (
                  <div
                    key={att.id}
                    className="p-2.5 rounded-xl border border-slate-200 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-800 truncate">{att.fileName}</div>
                      <div className="text-slate-500 font-mono-tabular">
                        {(att.sizeBytes / 1024).toFixed(0)} KB · {att.uploadedBy}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleDownloadAttachment(att)}
                        className="px-2.5 py-1.5 border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-700 font-medium"
                      >
                        Baixar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveAttachment(att.id)}
                        className="px-2 py-1.5 text-slate-500 hover:text-red-700"
                      >
                        Remover
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Editable Structured Sheet Column */}
        <section
          className={`lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-6 ${
            mobileSection === 'ficha' ? 'block' : 'hidden lg:block'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Ficha editável de atendimento</h2>
              <p className="text-xs text-slate-500">
                Incertezas marcadas como &ldquo;a confirmar&rdquo; · Confira todos os itens antes de confirmar
              </p>
            </div>
            <div className="text-right">
              <button
                type="button"
                onClick={() => handleSaveSheet()}
                disabled={savingSheet || (!dirty && saveState !== 'error')}
                className="min-h-[40px] px-3.5 py-2 bg-slate-900 disabled:bg-slate-200 disabled:text-slate-500 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingSheet ? 'Salvando...' : saveState === 'error' ? 'Tentar salvar novamente' : 'Salvar edições'}</span>
              </button>
              <div className="mt-1 text-[11px] font-mono-tabular">
                {saveState === 'error' ? (
                  <span className="text-red-700 font-semibold">Não salvo — tente de novo</span>
                ) : dirty ? (
                  <span className="text-amber-700">Alterações não salvas</span>
                ) : saveState === 'saved' && lastSavedAt ? (
                  <span className="text-emerald-700">Salvo às {lastSavedAt}</span>
                ) : (
                  <span className="text-slate-400">
                    Salvo às {new Date(caseItem.updatedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">Área jurídica</label>
              <select
                value={sheet.area}
                onChange={(e) => {
                  setSheet({ ...sheet, area: e.target.value as LegalArea });
                  setDirty(true);
                }}
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#162947]"
              >
                {LEGAL_AREAS.map((area) => (
                  <option key={area} value={area}>
                    {area}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">Nível de atenção inicial</label>
              <select
                value={sheet.urgencyLevel}
                onChange={(e) => {
                  setSheet({ ...sheet, urgencyLevel: e.target.value as UrgencyLevel });
                  setDirty(true);
                }}
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#162947]"
              >
                <option value="alta">Alta atenção</option>
                <option value="media">Média atenção</option>
                <option value="normal">Fluxo normal</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1.5">Resumo do atendimento</label>
            <textarea
              rows={3}
              value={sheet.summary}
              onChange={(e) => {
                setSheet({ ...sheet, summary: e.target.value });
                setDirty(true);
              }}
              className="w-full p-3 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#162947] leading-relaxed"
            />
          </div>

          {/* Facts */}
          <div className="space-y-3">
            <div className="text-sm font-semibold text-slate-900">Fatos extraídos</div>
            <div className="space-y-2">
              {sheet.facts.map((fact, idx) => (
                <div key={fact.id} className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
                  <textarea
                    rows={2}
                    value={fact.description}
                    onChange={(e) => {
                      const next = [...sheet.facts];
                      next[idx] = { ...fact, description: e.target.value };
                      setSheet({ ...sheet, facts: next });
                      setDirty(true);
                    }}
                    className="w-full p-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#162947]"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const next = [...sheet.facts];
                        next[idx] = {
                          ...fact,
                          status:
                            fact.status === 'a_confirmar' ? 'confirmado_relato' : 'a_confirmar',
                        };
                        setSheet({ ...sheet, facts: next });
                        setDirty(true);
                      }}
                      className={`min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                        fact.status === 'a_confirmar'
                          ? 'bg-amber-50 border-amber-200 text-amber-800'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      }`}
                    >
                      {fact.status === 'a_confirmar' ? 'Marcado: a confirmar' : 'Presente no relato'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSheet({
                          ...sheet,
                          facts: sheet.facts.filter((f) => f.id !== fact.id),
                        });
                        setDirty(true);
                      }}
                      className="text-xs text-slate-500 hover:text-red-700 min-h-[34px] px-2"
                    >
                      Remover
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newFactText}
                onChange={(e) => setNewFactText(e.target.value)}
                placeholder="Descreva novo fato para incluir na ficha..."
                className="flex-1 min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-xl"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newFactText.trim()) return;
                  setSheet({
                    ...sheet,
                    facts: [
                      ...sheet.facts,
                      {
                        id: `f-${Date.now()}`,
                        description: newFactText.trim(),
                        status: 'confirmado_relato',
                      },
                    ],
                  });
                  setNewFactText('');
                  setDirty(true);
                }}
                className="min-h-[42px] px-3.5 py-2 border border-slate-300 text-slate-700 text-xs font-semibold rounded-xl hover:bg-slate-50 inline-flex items-center gap-1 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Incluir</span>
              </button>
            </div>
          </div>

          {/* AI Suggestions strictly separated from narrative facts */}
          <div className="space-y-2.5 p-4 rounded-xl bg-amber-50/70 border border-amber-200">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-semibold text-amber-950">
                Sugestões da IA — a confirmar (não são fatos do relato)
              </div>
            </div>
            <p className="text-xs text-amber-900">
              Possíveis provas, perguntas e documentos sugeridos para o advogado conferir com o cliente. A IA nunca afirma prazos legais.
            </p>
            {(sheet.aiSuggestions ?? []).length === 0 ? (
              <p className="text-xs text-amber-800">Nenhuma sugestão adicional registrada.</p>
            ) : (
              <ul className="space-y-2">
                {(sheet.aiSuggestions ?? []).map((sug) => (
                  <li
                    key={sug.id}
                    className="p-2.5 rounded-lg bg-white border border-amber-200/80 flex items-start justify-between gap-3 text-xs text-slate-800"
                  >
                    <div>
                      <span className="font-semibold text-amber-900">[Sugestão a confirmar] </span>
                      <span>{sug.text}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSheet({
                          ...sheet,
                          aiSuggestions: (sheet.aiSuggestions ?? []).filter((s) => s.id !== sug.id),
                        });
                        setDirty(true);
                      }}
                      className="text-slate-500 hover:text-red-700 shrink-0"
                    >
                      Remover
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Urgency Points */}
          <div className="space-y-2">
            <div className="text-sm font-semibold text-slate-900">Pontos de urgência</div>
            {sheet.urgencyPoints.length === 0 ? (
              <p className="text-xs text-slate-500">Nenhum ponto de urgência sinalizado.</p>
            ) : (
              <ul className="space-y-1.5">
                {sheet.urgencyPoints.map((pt, idx) => (
                  <li
                    key={idx}
                    className="flex items-start justify-between gap-3 p-2.5 rounded-xl bg-red-50/60 border border-red-200/80 text-xs text-slate-800"
                  >
                    <span>{pt}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setSheet({
                          ...sheet,
                          urgencyPoints: sheet.urgencyPoints.filter((_, i) => i !== idx),
                        });
                        setDirty(true);
                      }}
                      className="text-slate-500 hover:text-red-700 shrink-0"
                    >
                      Remover
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Missing Info (a confirmar) */}
          <div className="space-y-3">
            <div className="text-sm font-semibold text-slate-900">
              Informações faltantes (a confirmar)
            </div>
            <div className="space-y-2">
              {sheet.missingInfo.map((item, idx) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200"
                >
                  <button
                    type="button"
                    onClick={() => {
                      const next = [...sheet.missingInfo];
                      next[idx] = {
                        ...item,
                        status: item.status === 'a_confirmar' ? 'resolvido' : 'a_confirmar',
                      };
                      setSheet({ ...sheet, missingInfo: next });
                      setDirty(true);
                    }}
                    className="flex items-center gap-2.5 text-left flex-1 min-h-[36px]"
                  >
                    <FileWarning
                      className={`w-4 h-4 shrink-0 ${
                        item.status === 'a_confirmar' ? 'text-amber-600' : 'text-emerald-600'
                      }`}
                    />
                    <span
                      className={`text-sm ${
                        item.status === 'resolvido' ? 'line-through text-slate-400' : 'text-slate-800'
                      }`}
                    >
                      {item.label}
                    </span>
                  </button>
                  <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
                    {item.status === 'a_confirmar' ? 'A confirmar' : 'Confirmado'}
                  </span>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newMissingText}
                onChange={(e) => setNewMissingText(e.target.value)}
                placeholder="Descrever informação pendente (a confirmar)..."
                className="flex-1 min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-xl"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newMissingText.trim()) return;
                  const txt = newMissingText.trim();
                  setSheet({
                    ...sheet,
                    missingInfo: [
                      ...sheet.missingInfo,
                      {
                        id: `m-${Date.now()}`,
                        label: txt.toLowerCase().includes('a confirmar') ? txt : `${txt} (a confirmar)`,
                        status: 'a_confirmar',
                      },
                    ],
                  });
                  setNewMissingText('');
                  setDirty(true);
                }}
                className="min-h-[42px] px-3.5 py-2 border border-slate-300 text-slate-700 text-xs font-semibold rounded-xl hover:bg-slate-50 inline-flex items-center gap-1 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Incluir</span>
              </button>
            </div>
          </div>

          {/* Required Documents Interactive Checklist */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-semibold text-slate-900">
                Checklist de documentos necessários
              </div>
              <span className="text-xs text-slate-500 font-mono-tabular">
                {docsReceivedCount} de {sheet.requiredDocuments.length} recebidos
              </span>
            </div>
            <div className="space-y-2">
              {sheet.requiredDocuments.map((doc, idx) => (
                <label
                  key={doc.id}
                  className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <input
                      type="checkbox"
                      checked={doc.received}
                      onChange={() => handleToggleDocumentReceived(idx)}
                      className="w-4 h-4 rounded border-slate-300 text-[#162947]"
                    />
                    <div className="min-w-0">
                      <span className={`text-sm ${doc.received ? 'text-slate-400 line-through' : 'text-slate-800'}`}>
                        {doc.name}
                      </span>
                      <div className="text-[11px] text-slate-500">
                        {doc.fromNarrative ? 'Citado no relato / incluído pelo advogado' : 'Sugestão a confirmar'}
                      </div>
                    </div>
                  </div>
                  <span className="text-xs text-slate-500 whitespace-nowrap">
                    {doc.received ? 'Recebido' : 'Pendente'}
                  </span>
                </label>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newDocText}
                onChange={(e) => setNewDocText(e.target.value)}
                placeholder="Adicionar documento necessário à lista..."
                className="flex-1 min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-xl"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newDocText.trim()) return;
                  setSheet({
                    ...sheet,
                    requiredDocuments: [
                      ...sheet.requiredDocuments,
                      { id: `d-${Date.now()}`, name: newDocText.trim(), received: false, fromNarrative: true },
                    ],
                  });
                  setNewDocText('');
                  setDirty(true);
                }}
                className="min-h-[42px] px-3.5 py-2 border border-slate-300 text-slate-700 text-xs font-semibold rounded-xl hover:bg-slate-50 inline-flex items-center gap-1 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Incluir</span>
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1.5">
              Notas de conferência do advogado
            </label>
            <textarea
              rows={2}
              value={reviewNotes}
              onChange={(e) => {
                setReviewNotes(e.target.value);
                setDirty(true);
              }}
              placeholder="Registre observações jurídicas após comparar com o relato original..."
              className="w-full p-3 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#162947]"
            />
          </div>

          {/* Mandatory Review Checklist inside Ficha Tab ONLY */}
          {!caseItem.review.reviewed && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="text-sm font-semibold text-slate-900">
                Checklist obrigatório para confirmação da revisão
              </div>
              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={checklist.factsChecked}
                  onChange={(e) =>
                    setChecklist({ ...checklist, factsChecked: e.target.checked })
                  }
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#162947]"
                />
                <span>Fatos conferidos frente ao relato original do cliente.</span>
              </label>
              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={checklist.uncertaintiesHandled}
                  onChange={(e) =>
                    setChecklist({ ...checklist, uncertaintiesHandled: e.target.checked })
                  }
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#162947]"
                />
                <span>
                  Itens marcados como &ldquo;a confirmar&rdquo; foram verificados ou mantidos como pendência.
                </span>
              </label>
              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={checklist.docsChecked}
                  onChange={(e) =>
                    setChecklist({ ...checklist, docsChecked: e.target.checked })
                  }
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#162947]"
                />
                <span>Lista de documentos necessários foi revisada para solicitação ao cliente.</span>
              </label>

              <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                {!checklistComplete && (
                  <span className="text-[11px] text-amber-800">
                    Marque os 3 itens acima para habilitar a confirmação.
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleConfirmReview}
                  disabled={confirmingReview || !checklistComplete}
                  className="min-h-[44px] px-5 py-2.5 bg-[#162947] hover:bg-[#1E3A63] disabled:bg-slate-200 disabled:text-slate-500 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 whitespace-nowrap sm:ml-auto"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{confirmingReview ? 'Confirmando...' : 'Confirmar revisão da ficha'}</span>
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Section 5: Lawyer-Confirmed Deadlines (starts blank — NO default date) */}
      <section
        className={`bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5 ${
          mobileSection === 'prazos' ? 'block' : 'hidden lg:block'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Agenda de prazos informados e confirmados pelo advogado
            </h2>
            <p className="text-xs text-slate-600">
              Alertas em <strong>7, 3 e 1 dia</strong> (painel e notificação por e-mail).{' '}
              <span className="text-slate-800 font-medium">
                A IA nunca calcula nem confirma prazo processual.
              </span>
            </p>
          </div>
          <CalendarClock className="w-5 h-5 text-slate-400 shrink-0 hidden sm:block" />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleCreateDeadline} className="lg:col-span-5 space-y-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-xs font-semibold text-slate-900">Registrar novo prazo (sem data padrão)</div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Descrição do prazo *</label>
              <input
                type="text"
                value={dlTitle}
                onChange={(e) => setDlTitle(e.target.value)}
                placeholder="Descreva o compromisso ou prazo"
                className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Data confirmada *</label>
                <input
                  type="date"
                  value={dlDate}
                  onChange={(e) => setDlDate(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-xl"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Tipo *</label>
                <select
                  value={dlType}
                  onChange={(e) => setDlType(e.target.value as 'processual' | 'interno')}
                  className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl"
                >
                  <option value="interno">Interno</option>
                  <option value="processual">Processual</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Responsável pelo prazo</label>
              <select
                value={dlAssigneeId}
                onChange={(e) => setDlAssigneeId(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl"
              >
                {officeMembers
                  .filter((m) => m.active)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.role})
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Origem da informação</label>
              <input
                type="text"
                value={dlSourceNote}
                onChange={(e) => setDlSourceNote(e.target.value)}
                placeholder="Ex.: Informado pelo cliente ou lido na intimação"
                className="w-full min-h-[42px] px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={dlEmailNotify}
                onChange={(e) => setDlEmailNotify(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-[#162947]"
              />
              <span>Enviar alertas de 7, 3 e 1 dia por e-mail ao responsável</span>
            </label>

            <button
              type="submit"
              disabled={savingDeadline}
              className="w-full min-h-[44px] px-4 py-2.5 bg-[#162947] hover:bg-[#1E3A63] text-white text-xs font-semibold rounded-xl transition-colors whitespace-nowrap"
            >
              {savingDeadline ? 'Confirmando...' : 'Confirmar prazo manualmente'}
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {caseDeadlines.length === 0 ? (
              <div className="p-6 rounded-xl border border-dashed border-slate-300 text-center text-sm text-slate-500">
                Nenhum prazo confirmado manualmente para este atendimento.
              </div>
            ) : (
              caseDeadlines.map((dl) => {
                const daysLeft = computeDaysUntil(dl.dueDate);
                const alertStatus = dl.completed
                  ? 'Cumprido'
                  : daysLeft < 0
                    ? `Vencido há ${Math.abs(daysLeft)} dia(s)`
                    : daysLeft === 0
                      ? 'Vence hoje'
                      : daysLeft <= 1
                        ? 'Alerta crítico (1 dia)'
                        : daysLeft <= 3
                          ? 'Alerta próximo (3 dias)'
                          : daysLeft <= 7
                            ? 'Alerta preventivo (7 dias)'
                            : `Faltam ${daysLeft} dias`;

                return (
                  <div
                    key={dl.id}
                    className="p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono-tabular">
                        <span>{new Date(`${dl.dueDate}T12:00:00`).toLocaleDateString('pt-BR')}</span>
                        <span aria-hidden="true">·</span>
                        <span>{dl.deadlineType === 'processual' ? 'Processual' : 'Interno'}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            dl.completed
                              ? 'text-emerald-700 font-medium'
                              : daysLeft <= 1
                                ? 'text-red-700 font-semibold'
                                : daysLeft <= 3
                                  ? 'text-amber-700 font-semibold'
                                  : 'text-slate-700 font-medium'
                          }
                        >
                          {alertStatus}
                        </span>
                      </div>
                      <div className={`text-sm font-semibold ${dl.completed ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                        {dl.title}
                      </div>
                      <div className="text-xs text-slate-500">
                        Responsável: {dl.assignedToName} · Confirmado por {dl.confirmedBy}
                        {dl.emailNotify ? ' · Alerta por e-mail ativo' : ''}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleToggleDeadlineComplete(dl)}
                      className="min-h-[40px] px-3.5 py-2 border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 rounded-xl whitespace-nowrap self-start sm:self-center"
                    >
                      {dl.completed ? 'Reabrir' : 'Marcar cumprido'}
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </section>

      {/* Section 6: Fee Proposal & Pix Billing (NO review bypass button; starts blank; final confirmation modal) */}
      <section
        className={`bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5 ${
          mobileSection === 'honorarios' ? 'block' : 'hidden lg:block'
        }`}
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Proposta de honorários e cobrança via Pix
            </h2>
            <p className="text-xs text-slate-600">
              Chave Pix do escritório ({office.pixKeyType}: <span className="font-mono-tabular">{office.pixKey}</span>) · Confirmação manual de pagamento
            </p>
          </div>
          <QrCode className="w-5 h-5 text-slate-400 shrink-0" />
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 text-[#162947] shrink-0 mt-0.5" />
          <span>
            <strong>Baixa exclusivamente manual:</strong> este aplicativo não consulta seu extrato bancário
            automaticamente. Ao marcar uma cobrança como paga, registre a referência do comprovante conferido.
          </span>
        </div>

        {!caseItem.review.reviewed ? (
          <div className="p-5 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900 space-y-2">
            <div className="font-semibold">Proposta bloqueada até a revisão obrigatória</div>
            <p className="text-xs leading-relaxed">
              Por segurança jurídica, conclua o checklist e confirme a revisão na aba{' '}
              <strong>Ficha</strong> antes de preencher uma proposta de honorários ou gerar código Pix.
            </p>
            <button
              type="button"
              onClick={() => setMobileSection('ficha')}
              className="lg:hidden min-h-[40px] px-4 py-2 bg-[#162947] text-white text-xs font-semibold rounded-xl"
            >
              Ir para a Ficha
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form onSubmit={handleReviewProposalStep} className="lg:col-span-5 space-y-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-xs font-semibold text-slate-900">Nova proposta de honorários (em branco)</div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Valor dos honorários (R$) *</label>
                <input
                  type="text"
                  value={amountReais}
                  onChange={(e) => setAmountReais(e.target.value)}
                  placeholder="Informe o valor combinado"
                  className="w-full min-h-[42px] px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-xl"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Condição de pagamento *</label>
                <input
                  type="text"
                  value={paymentTerms}
                  onChange={(e) => setPaymentTerms(e.target.value)}
                  placeholder="Descreva forma e parcelas"
                  className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Escopo dos serviços *</label>
                <textarea
                  rows={2}
                  value={scopeSummary}
                  onChange={(e) => setScopeSummary(e.target.value)}
                  placeholder="Detalhe o serviço jurídico incluído..."
                  className="w-full p-2.5 text-sm bg-white border border-slate-300 rounded-xl"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Validade da proposta *</label>
                <input
                  type="date"
                  value={validUntil}
                  onChange={(e) => setValidUntil(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-xl"
                  required
                />
              </div>
              <button
                type="submit"
                className="w-full min-h-[44px] px-4 py-2.5 bg-[#162947] hover:bg-[#1E3A63] text-white text-xs font-semibold rounded-xl transition-colors whitespace-nowrap"
              >
                Revisar dados antes de gerar Pix
              </button>
            </form>

            <div className="lg:col-span-7 space-y-4">
              {caseProposals.length === 0 ? (
                <div className="p-6 rounded-xl border border-dashed border-slate-300 text-center text-sm text-slate-500">
                  Nenhuma proposta de honorários emitida ainda para este atendimento.
                </div>
              ) : (
                caseProposals.map((prop) => (
                  <div key={prop.id} className="p-4 sm:p-5 rounded-xl border border-slate-200 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-xs text-slate-500 font-mono-tabular">
                          Validade: {new Date(`${prop.validUntil}T12:00:00`).toLocaleDateString('pt-BR')} ·{' '}
                          {prop.status === 'paga' ? 'Pago (baixa manual)' : 'Aguardando confirmação manual'}
                        </div>
                        <div className="mt-1 text-xl font-bold text-slate-900 font-mono-tabular">
                          {formatCurrencyBRL(prop.amountCents)}
                        </div>
                        <div className="text-xs text-slate-600">{prop.paymentTerms}</div>
                      </div>
                      {prop.status === 'paga' && (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Baixa registrada</span>
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-slate-700 leading-relaxed">{prop.scopeSummary}</p>

                    <div className="flex flex-col sm:flex-row items-center gap-4 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                      <PixQrSvg payload={prop.pixPayload} size={132} />
                      <div className="flex-1 min-w-0 w-full space-y-2">
                        <div className="text-xs font-semibold text-slate-800">
                          Pix Copia e Cola
                        </div>
                        <div className="p-2 rounded-lg bg-white border border-slate-200 text-[11px] font-mono-tabular text-slate-600 break-all max-h-20 overflow-y-auto">
                          {prop.pixPayload}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopyPix(prop)}
                          className="min-h-[40px] px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>{copiedPixId === prop.id ? 'Código copiado' : 'Copiar Pix Copia e Cola'}</span>
                        </button>
                      </div>
                    </div>

                    {prop.status !== 'paga' ? (
                      <div className="flex flex-col sm:flex-row gap-2 pt-1">
                        <input
                          type="text"
                          value={paymentNoteInput[prop.id] ?? ''}
                          onChange={(e) =>
                            setPaymentNoteInput({ ...paymentNoteInput, [prop.id]: e.target.value })
                          }
                          placeholder="Obrigatório: observação ou ID do comprovante..."
                          className="flex-1 min-h-[42px] px-3 py-2 text-xs border border-slate-300 rounded-xl"
                        />
                        <button
                          type="button"
                          onClick={() => handleMarkPaid(prop.id)}
                          disabled={
                            markingPaidId === prop.id ||
                            (paymentNoteInput[prop.id] ?? '').trim().length < 5
                          }
                          className="min-h-[42px] px-4 py-2 bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-500 hover:bg-emerald-800 text-white text-xs font-semibold rounded-xl whitespace-nowrap"
                        >
                          {markingPaidId === prop.id ? 'Registrando...' : 'Registrar pagamento manual'}
                        </button>
                      </div>
                    ) : (
                      <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                        Pago em{' '}
                        <span className="font-mono-tabular">
                          {prop.paidAt ? new Date(prop.paidAt).toLocaleString('pt-BR') : ''}
                        </span>{' '}
                        · Baixa por <strong>{prop.registeredBy}</strong> ({prop.paymentNote})
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </section>

      {/* Final Confirmation Modal before generating Pix */}
      {pendingProposalSummary && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-900">
              Confirmar proposta antes de gerar Pix
            </h3>
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs text-slate-700">
              <div>
                <span className="text-slate-500">Cliente:</span>{' '}
                <strong className="text-slate-900">{caseItem.clientName}</strong>
              </div>
              <div>
                <span className="text-slate-500">Valor:</span>{' '}
                <strong className="text-slate-900 font-mono-tabular">
                  {formatCurrencyBRL(pendingProposalSummary.amountCents)}
                </strong>
              </div>
              <div>
                <span className="text-slate-500">Condições:</span>{' '}
                <span className="text-slate-900">{pendingProposalSummary.paymentTerms}</span>
              </div>
              <div>
                <span className="text-slate-500">Escopo:</span>{' '}
                <span className="text-slate-900">{pendingProposalSummary.scopeSummary}</span>
              </div>
              <div>
                <span className="text-slate-500">Validade:</span>{' '}
                <span className="font-mono-tabular text-slate-900">
                  {new Date(`${pendingProposalSummary.validUntil}T12:00:00`).toLocaleDateString('pt-BR')}
                </span>
              </div>
              <div>
                <span className="text-slate-500">Chave Pix destino:</span>{' '}
                <span className="font-mono-tabular text-slate-900">{office.pixKey}</span>
              </div>
            </div>
            <p className="text-xs text-slate-600">
              A confirmação de recebimento será feita manualmente por você após conferência no extrato.
            </p>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setPendingProposalSummary(null)}
                className="min-h-[44px] px-4 py-2 border border-slate-300 text-slate-700 text-sm font-medium rounded-xl"
              >
                Voltar para editar
              </button>
              <button
                type="button"
                onClick={handleConfirmGenerateProposal}
                disabled={creatingProposal}
                className="min-h-[44px] px-5 py-2 bg-[#162947] hover:bg-[#1E3A63] text-white text-sm font-semibold rounded-xl"
              >
                {creatingProposal ? 'Gerando...' : 'Confirmar e gerar cobrança Pix'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LGPD Delete Confirmation Modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Excluir dados do cliente (LGPD)</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Esta ação apaga permanentemente o atendimento de <strong>{caseItem.clientName}</strong>, relato
              original, ficha editável, anexos, prazos e propostas vinculadas neste escritório, mantendo apenas o
              registro da exclusão no histórico de acessos.
            </p>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                className="min-h-[44px] px-4 py-2 border border-slate-300 text-slate-700 text-sm font-medium rounded-xl hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleDeleteCase}
                disabled={deleting}
                className="min-h-[44px] px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-semibold rounded-xl"
              >
                {deleting ? 'Excluindo...' : 'Confirmar exclusão definitiva'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
