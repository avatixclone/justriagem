import React, { useState } from 'react';
import { Bell, CalendarClock, CheckCircle2, Mail, Plus, ShieldAlert } from 'lucide-react';
import type { ConfirmedDeadline, LawyerProfile, LegalCase } from '../types';

interface DeadlinesViewProps {
  token: string;
  currentUser: LawyerProfile;
  officeMembers: LawyerProfile[];
  deadlines: ConfirmedDeadline[];
  cases: LegalCase[];
  onOpenCase: (caseId: string) => void;
  onDeadlineCreated: (dl: ConfirmedDeadline) => void;
  onDeadlineUpdated: (dl: ConfirmedDeadline) => void;
}

function getDaysRemaining(dueDate: string): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [y, m, d] = dueDate.split('-').map(Number);
  const target = new Date(y, (m || 1) - 1, d || 1);
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}

function computeAlertBadgeState(
  daysLeft: number,
  windowDays: 7 | 3 | 1,
  acked: boolean
): { label: string; className: string } {
  if (acked) {
    return {
      label: 'Ciente',
      className: 'bg-emerald-50 border-emerald-200 text-emerald-800',
    };
  }
  if (daysLeft < 0) {
    return {
      label: 'Vencido',
      className: 'bg-red-50 border-red-200 text-red-800',
    };
  }
  if (daysLeft <= windowDays) {
    return {
      label: 'Ativo (pendente ciência)',
      className: 'bg-amber-50 border-amber-300 text-amber-900',
    };
  }
  return {
    label: 'Pendente',
    className: 'bg-slate-50 border-slate-200 text-slate-600',
  };
}

export function DeadlinesView({
  token,
  currentUser,
  officeMembers,
  deadlines,
  cases,
  onOpenCase,
  onDeadlineCreated,
  onDeadlineUpdated,
}: DeadlinesViewProps) {
  const [filter, setFilter] = useState<'ativos' | 'alertas' | 'concluidos'>('ativos');
  const [showAddForm, setShowAddForm] = useState(false);

  // Blank initial values — NO default date
  const [caseId, setCaseId] = useState(cases[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [deadlineType, setDeadlineType] = useState<'processual' | 'interno'>('interno');
  const [assignedToId, setAssignedToId] = useState(currentUser.id);
  const [emailNotify, setEmailNotify] = useState(true);
  const [sourceNote, setSourceNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const getCaseName = (id: string) => cases.find((c) => c.id === id)?.clientName ?? 'Atendimento';

  const filtered = deadlines.filter((dl) => {
    const days = getDaysRemaining(dl.dueDate);
    if (filter === 'concluidos') return dl.completed;
    if (filter === 'alertas') return !dl.completed && days <= 7;
    return !dl.completed;
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!caseId || !title.trim() || !dueDate) {
      setError('Selecione o atendimento, informe a descrição e escolha a data manualmente.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/deadlines', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          caseId,
          title: title.trim(),
          dueDate,
          deadlineType,
          assignedToId,
          emailNotify,
          sourceNote,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Erro ao registrar prazo.');
        return;
      }
      onDeadlineCreated(data.deadline as ConfirmedDeadline);
      setTitle('');
      setDueDate('');
      setSourceNote('');
      setShowAddForm(false);
    } catch {
      setError('Erro de rede ao salvar prazo.');
    } finally {
      setSaving(false);
    }
  };

  const handleAckAlert = async (dl: ConfirmedDeadline, windowKey: 'days7' | 'days3' | 'days1') => {
    const nextAck = { ...dl.alertsAck, [windowKey]: !dl.alertsAck[windowKey] };
    try {
      const res = await fetch(`/api/deadlines/${dl.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ alertsAck: nextAck }),
      });
      const data = await res.json();
      if (res.ok) onDeadlineUpdated(data.deadline as ConfirmedDeadline);
    } catch {
      setError('Erro ao atualizar alerta.');
    }
  };

  const handleToggleDone = async (dl: ConfirmedDeadline) => {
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
      if (res.ok) onDeadlineUpdated(data.deadline as ConfirmedDeadline);
    } catch {
      setError('Erro ao atualizar prazo.');
    }
  };

  return (
    <div className="space-y-5 pb-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Agenda de prazos confirmados</h1>
          <p className="mt-1 text-sm text-slate-600">
            Alertas em 7, 3 e 1 dia no painel e por e-mail. Datas inseridas exclusivamente pelo advogado.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAddForm(!showAddForm)}
          disabled={cases.length === 0}
          className="min-h-[44px] px-4 py-2.5 bg-[#162947] hover:bg-[#1E3A63] disabled:opacity-50 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 whitespace-nowrap self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>Confirmar novo prazo</span>
        </button>
      </div>

      <div className="p-3.5 rounded-xl bg-slate-100 border border-slate-200 text-xs text-slate-700 flex items-start gap-2.5">
        <ShieldAlert className="w-4 h-4 text-[#162947] shrink-0 mt-0.5" />
        <span>
          <strong>Regra de segurança profissional:</strong> a IA nunca calcula, estima ou confirma prazos processuais.
          Todo prazo desta agenda exige conferência e confirmação humana do advogado responsável.
        </span>
      </div>

      {showAddForm && (
        <form onSubmit={handleCreate} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="text-sm font-semibold text-slate-900">
            Cadastrar prazo conferido pelo advogado (sem data padrão)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Atendimento vinculado *</label>
              <select
                value={caseId}
                onChange={(e) => setCaseId(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              >
                {cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.clientName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Data confirmada *</label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-xl"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tipo de prazo *</label>
              <select
                value={deadlineType}
                onChange={(e) => setDeadlineType(e.target.value as 'processual' | 'interno')}
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              >
                <option value="interno">Interno</option>
                <option value="processual">Processual</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Responsável *</label>
              <select
                value={assignedToId}
                onChange={(e) => setAssignedToId(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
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
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Descrição do prazo ou compromisso *</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Descreva o prazo ou compromisso a cumprir"
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-xl"
                required
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Origem da informação</label>
              <input
                type="text"
                value={sourceNote}
                onChange={(e) => setSourceNote(e.target.value)}
                placeholder="Ex.: Informado pelo cliente / lido na intimação"
                className="w-full min-h-[44px] px-3 py-2 text-xs border border-slate-300 rounded-xl"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={emailNotify}
                  onChange={(e) => setEmailNotify(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-[#162947]"
                />
                <span>Ativar notificação por e-mail nos alertas de 7, 3 e 1 dia</span>
              </label>
            </div>
          </div>
          {error && <div className="text-xs text-red-700">{error}</div>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="min-h-[42px] px-4 py-2 border border-slate-300 rounded-xl text-xs font-medium text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] px-5 py-2 bg-[#162947] text-white rounded-xl text-xs font-semibold"
            >
              {saving ? 'Salvando...' : 'Confirmar prazo'}
            </button>
          </div>
        </form>
      )}

      <div className="inline-flex p-1 bg-slate-200/70 rounded-xl gap-1">
        {(
          [
            ['ativos', 'Ativos'],
            ['alertas', 'Alertas (≤ 7 dias)'],
            ['concluidos', 'Cumpridos'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              filter === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-2">
          <CalendarClock className="w-8 h-8 text-slate-300 mx-auto" />
          <div className="text-sm font-medium text-slate-700">Nenhum prazo nesta visualização</div>
          <p className="text-xs text-slate-500">
            Confirme datas informadas pelo cliente ou extraídas de documentos físicos para ativar os alertas.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((dl) => {
            const days = getDaysRemaining(dl.dueDate);
            const countdownText =
              days < 0
                ? `Vencido há ${Math.abs(days)} dia(s)`
                : days === 0
                  ? 'Vence hoje'
                  : days === 1
                    ? 'Falta 1 dia'
                    : `Faltam ${days} dias`;

            return (
              <div
                key={dl.id}
                className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono-tabular">
                      <span className="font-semibold text-slate-900">
                        {new Date(`${dl.dueDate}T12:00:00`).toLocaleDateString('pt-BR')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-sans font-medium text-slate-700">
                        {dl.deadlineType === 'processual' ? 'Processual' : 'Interno'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          dl.completed
                            ? 'text-emerald-700 font-medium'
                            : days < 0
                              ? 'text-red-700 font-semibold'
                              : days <= 1
                                ? 'text-red-700 font-semibold'
                                : days <= 3
                                  ? 'text-amber-700 font-semibold'
                                  : 'text-slate-700 font-medium'
                        }
                      >
                        {dl.completed ? 'Cumprido' : countdownText}
                      </span>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => onOpenCase(dl.caseId)}
                        className="text-[#162947] hover:underline font-sans font-medium"
                      >
                        {getCaseName(dl.caseId)}
                      </button>
                    </div>
                    <h3 className="text-base font-semibold text-slate-900">{dl.title}</h3>
                    <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2">
                      <span>Responsável: <strong>{dl.assignedToName}</strong></span>
                      <span aria-hidden="true">·</span>
                      <span>Confirmado por {dl.confirmedBy}</span>
                      {dl.emailNotify && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-slate-700">
                            <Mail className="w-3 h-3" />
                            <span>Alerta por e-mail ativo</span>
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">{dl.sourceNote}</p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleToggleDone(dl)}
                    className="min-h-[40px] px-3.5 py-2 border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap self-start"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{dl.completed ? 'Reabrir prazo' : 'Marcar cumprido'}</span>
                  </button>
                </div>

                {!dl.completed && (
                  <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-xs text-slate-500 mr-1">
                      <Bell className="w-3.5 h-3.5" />
                      <span>Alertas 7 / 3 / 1 dia:</span>
                    </span>
                    {(
                      [
                        ['days7', 7, '7 dias'],
                        ['days3', 3, '3 dias'],
                        ['days1', 1, '1 dia'],
                      ] as const
                    ).map(([key, windowDays, label]) => {
                      const st = computeAlertBadgeState(days, windowDays, dl.alertsAck[key]);
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => handleAckAlert(dl, key)}
                          className={`min-h-[34px] px-3 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${st.className}`}
                        >
                          {label}: {st.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
