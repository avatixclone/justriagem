import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Lock,
  PlugZap,
  RefreshCw,
  Send,
  ShieldCheck,
  Webhook,
  XCircle,
} from 'lucide-react';
import type {
  AsaasEnvironment,
  AvatixPayAdminConfigResponse,
  WebhookEventStatus,
} from '../types';

interface AdminIntegrationsViewProps {
  token: string;
}

const STATUS_LABELS: Record<WebhookEventStatus, { label: string; className: string }> = {
  received: { label: 'Recebido', className: 'text-slate-700' },
  processed: { label: 'Processado', className: 'text-emerald-700' },
  idempotent: { label: 'Idempotente', className: 'text-[#162947]' },
  ignored: { label: 'Ignorado', className: 'text-amber-700' },
  rejected: { label: 'Recusado', className: 'text-red-700' },
  error: { label: 'Erro', className: 'text-red-700' },
};

export function AdminIntegrationsView({ token }: AdminIntegrationsViewProps) {
  const [config, setConfig] = useState<AvatixPayAdminConfigResponse | null>(null);
  const [selectedEnv, setSelectedEnv] = useState<AsaasEnvironment>('sandbox');
  const [appCode, setAppCode] = useState('JUSTRIAGEM');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [webhookTokenInput, setWebhookTokenInput] = useState('');
  const [setActiveOnSave, setSetActiveOnSave] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const syncFormForEnv = useCallback(
    (data: AvatixPayAdminConfigResponse, env: AsaasEnvironment) => {
      const envCfg = data.environments[env];
      setAppCode(envCfg.appCode || 'JUSTRIAGEM');
      setApiKeyInput('');
      setWebhookTokenInput('');
      setSetActiveOnSave(data.activeEnvironment === env);
    },
    []
  );

  const loadConfig = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch('/api/admin/integrations/avatix-pay', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Não foi possível carregar as configurações de integração.');
        return;
      }
      setConfig(data);
      syncFormForEnv(data, selectedEnv);
    } catch {
      setError('Falha de conexão ao carregar configurações do Avatix Pay.');
    } finally {
      setLoading(false);
    }
  }, [token, selectedEnv, syncFormForEnv]);

  useEffect(() => {
    loadConfig();
    // Load once on mount; env switching handled by handleSelectEnv
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const handleSelectEnv = (env: AsaasEnvironment) => {
    setSelectedEnv(env);
    setFeedback(null);
    setError(null);
    if (config) {
      syncFormForEnv(config, env);
    }
  };

  const handleCopyWebhookUrl = async () => {
    if (!config?.webhookUrl) return;
    try {
      await navigator.clipboard.writeText(config.webhookUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      setFeedback({
        ok: false,
        text: 'Não foi possível copiar automaticamente. Selecione e copie o endereço manualmente.',
      });
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/integrations/avatix-pay', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          environment: selectedEnv,
          appCode: appCode.trim() || 'JUSTRIAGEM',
          apiKey: apiKeyInput.trim() || undefined,
          webhookToken: webhookTokenInput.trim() || undefined,
          setActive: setActiveOnSave,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Erro ao salvar credenciais.');
        return;
      }
      setConfig(data);
      syncFormForEnv(data, selectedEnv);
      setFeedback({
        ok: true,
        text: `Configuração de ${selectedEnv === 'production' ? 'Produção' : 'Sandbox'} salva com criptografia AES-256-GCM. Os campos secretos foram limpos e exibidos apenas mascarados.`,
      });
    } catch {
      setError('Falha de conexão ao salvar credenciais.');
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTestingConn(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/integrations/avatix-pay/test-connection', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          environment: selectedEnv,
          apiKey: apiKeyInput.trim() || undefined,
        }),
      });
      const data = await res.json();
      setFeedback({
        ok: Boolean(data.ok),
        text: data.message || (res.ok ? 'Conexão validada com o Asaas.' : 'Falha ao validar conexão.'),
      });
      await loadConfig();
    } catch {
      setFeedback({ ok: false, text: 'Erro de rede ao testar conexão com o Asaas.' });
    } finally {
      setTestingConn(false);
    }
  };

  const handleTestWebhook = async () => {
    setTestingWebhook(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/integrations/avatix-pay/test-webhook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ environment: selectedEnv }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ ok: false, text: data.error || 'Falha no teste de recebimento.' });
        return;
      }
      setFeedback({ ok: true, text: data.message });
      await loadConfig();
    } catch {
      setFeedback({ ok: false, text: 'Erro de rede ao executar teste de recebimento.' });
    } finally {
      setTestingWebhook(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500">
        Carregando configurações Asaas / Avatix Pay...
      </div>
    );
  }

  const currentEnvCfg = config?.environments[selectedEnv];
  const isSelectedActive = config?.activeEnvironment === selectedEnv;

  return (
    <div className="space-y-6">
      {/* Header & Security Summary */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <PlugZap className="w-5 h-5 text-[#162947]" />
              <h2 className="text-lg font-bold text-slate-900">
                Integrações · Asaas / Avatix Pay
              </h2>
            </div>
            <p className="text-xs text-slate-600 max-w-2xl">
              Gerencie credenciais separadas para <strong>Sandbox</strong> e <strong>Produção</strong> com
              troca imediata sem novo deploy. Nenhuma chave ou token é exibido em texto claro após salvar
              e nenhum webhook é criado diretamente no Asaas.
            </p>
          </div>
          <button
            type="button"
            onClick={loadConfig}
            className="min-h-[38px] px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 rounded-lg inline-flex items-center gap-1.5 self-start"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Atualizar</span>
          </button>
        </div>

        {/* External Encryption Key Warning */}
        {config && !config.encryptionKeyConfigured && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-900 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <strong>Atenção à chave externa de criptografia:</strong> defina{' '}
              <code className="font-mono-tabular">AVATIX_PAY_ENCRYPTION_KEY</code> (ou{' '}
              <code className="font-mono-tabular">DATA_ENCRYPTION_KEY</code>) nas variáveis de
              ambiente do Cloud Run antes de usar em produção. Neste ambiente o servidor está usando
              uma chave temporária em memória.
            </div>
          </div>
        )}

        {config && config.encryptionKeyConfigured && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
            <Lock className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>
              Criptografia autenticada <strong>AES-256-GCM</strong> ativa com chave externa ao banco (
              <code className="font-mono-tabular">{config.encryptionKeySource}</code>).
            </span>
          </div>
        )}

        {/* Receptor HTTPS URL Box */}
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#162947]">
              <Webhook className="w-4 h-4" />
              <span>URL HTTPS do receptor (Avatix Pay)</span>
            </div>
            <span className="text-[11px] text-slate-500">
              Ambiente ativo para novas cobranças:{' '}
              <strong className="text-slate-900">
                {config?.activeEnvironment === 'production' ? 'Produção' : 'Sandbox'}
              </strong>
            </span>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              readOnly
              value={config?.webhookUrl ?? ''}
              className="flex-1 min-h-[40px] px-3 py-2 text-xs font-mono-tabular bg-white border border-slate-300 rounded-lg text-slate-800"
            />
            <button
              type="button"
              onClick={handleCopyWebhookUrl}
              className="min-h-[40px] px-4 py-2 bg-[#162947] hover:bg-[#1E3A63] text-white text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedUrl ? 'URL copiada' : 'Copiar URL'}</span>
            </button>
          </div>
          <p className="text-[11px] text-slate-500">
            Configure esta URL no roteador central do <strong>Avatix Pay</strong> enviando o cabeçalho{' '}
            <code className="font-mono-tabular">asaas-access-token</code>. Não cadastre webhook direto no
            painel do Asaas. As cobranças usam <code className="font-mono-tabular">externalReference</code>{' '}
            no formato <code className="font-mono-tabular">{appCode || 'JUSTRIAGEM'}|ID_INTERNO</code>.
          </p>
        </div>

        {/* Legacy integration note */}
        <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span>
            Integração anterior (<code className="font-mono-tabular">POST /api/webhooks/asaas</code>)
            permanece preservada até a validação completa da migração das cobranças existentes
            {config?.legacyEnvConfigured ? ' (variáveis legadas detectadas no servidor).' : '.'}
          </span>
        </div>
      </section>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
          <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-start gap-2 ${
            feedback.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          ) : (
            <XCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Environment Selector & Credential Form */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="flex border-b border-slate-200 bg-slate-50">
          {(['sandbox', 'production'] as AsaasEnvironment[]).map((env) => {
            const activeTab = selectedEnv === env;
            const envInfo = config?.environments[env];
            const isRuntimeActive = config?.activeEnvironment === env;
            return (
              <button
                key={env}
                type="button"
                onClick={() => handleSelectEnv(env)}
                className={`flex-1 px-4 py-3 text-xs font-semibold text-left border-b-2 transition-colors ${
                  activeTab
                    ? 'bg-white border-[#162947] text-[#162947]'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span>{env === 'sandbox' ? 'Sandbox (Testes)' : 'Produção (Real)'}</span>
                  <span className="text-[11px] font-normal text-slate-500">
                    {isRuntimeActive
                      ? 'Ativo'
                      : envInfo?.apiKeyConfigured
                        ? 'Configurado'
                        : 'Não configurado'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Código do aplicativo
              </label>
              <input
                type="text"
                value={appCode}
                onChange={(e) => setAppCode(e.target.value.toUpperCase())}
                placeholder="JUSTRIAGEM"
                className="w-full min-h-[42px] px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-xl"
                required
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Prefixo enviado no <code className="font-mono-tabular">externalReference</code>:{' '}
                <code className="font-mono-tabular">{appCode || 'JUSTRIAGEM'}|ord-xxxx</code>
              </p>
            </div>

            <div className="flex flex-col justify-center p-3.5 rounded-xl border border-slate-200 bg-slate-50">
              <label className="flex items-start gap-2.5 cursor-pointer text-xs text-slate-800">
                <input
                  type="checkbox"
                  checked={setActiveOnSave}
                  onChange={(e) => setSetActiveOnSave(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#162947]"
                />
                <span>
                  <strong>Usar {selectedEnv === 'production' ? 'Produção' : 'Sandbox'} como ambiente ativo</strong>
                  <span className="block text-[11px] text-slate-500 mt-0.5">
                    {isSelectedActive
                      ? 'Este ambiente já está ativo para emissão de novas cobranças.'
                      : 'Ao salvar marcado, novas cobranças passarão a usar este ambiente sem deploy.'}
                  </span>
                </span>
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-slate-500" />
                <span>
                  Chave de API do Asaas ({selectedEnv === 'production' ? 'Produção' : 'Sandbox'})
                </span>
              </label>
              <input
                type="password"
                autoComplete="new-password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={
                  currentEnvCfg?.apiKeyConfigured
                    ? `Salva: ${currentEnvCfg.apiKeyMasked} (deixe em branco para manter)`
                    : 'Cole a chave de API gerada no Asaas...'
                }
                className="w-full min-h-[42px] px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-xl"
              />
              {currentEnvCfg?.apiKeyConfigured && (
                <p className="text-[11px] text-emerald-700 mt-1">
                  Credencial salva (mascarada):{' '}
                  <code className="font-mono-tabular">{currentEnvCfg.apiKeyMasked}</code>
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-slate-500" />
                <span>Token exclusivo do aplicativo (asaas-access-token)</span>
              </label>
              <input
                type="password"
                autoComplete="new-password"
                value={webhookTokenInput}
                onChange={(e) => setWebhookTokenInput(e.target.value)}
                placeholder={
                  currentEnvCfg?.webhookTokenConfigured
                    ? `Salvo: ${currentEnvCfg.webhookTokenMasked} (deixe em branco para manter)`
                    : 'Defina o token exclusivo enviado pelo Avatix Pay...'
                }
                className="w-full min-h-[42px] px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-xl"
              />
              {currentEnvCfg?.webhookTokenConfigured && (
                <p className="text-[11px] text-emerald-700 mt-1">
                  Token salvo (mascarado):{' '}
                  <code className="font-mono-tabular">{currentEnvCfg.webhookTokenMasked}</code>
                </p>
              )}
            </div>
          </div>

          {/* Last check metadata */}
          {currentEnvCfg && (currentEnvCfg.updatedAt || currentEnvCfg.lastConnectionTestAt || currentEnvCfg.lastWebhookReceivedAt) && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
              <div>
                <div className="font-semibold text-slate-800">Última atualização</div>
                <div>
                  {currentEnvCfg.updatedAt
                    ? `${new Date(currentEnvCfg.updatedAt).toLocaleString('pt-BR')} (${currentEnvCfg.updatedBy || 'admin'})`
                    : 'Nunca'}
                </div>
              </div>
              <div>
                <div className="font-semibold text-slate-800">Último teste de conexão</div>
                <div
                  className={
                    currentEnvCfg.lastConnectionTestOk === true
                      ? 'text-emerald-700'
                      : currentEnvCfg.lastConnectionTestOk === false
                        ? 'text-red-700'
                        : ''
                  }
                >
                  {currentEnvCfg.lastConnectionTestAt
                    ? `${new Date(currentEnvCfg.lastConnectionTestAt).toLocaleString('pt-BR')} — ${currentEnvCfg.lastConnectionTestOk ? 'OK' : 'Falhou'}`
                    : 'Ainda não testado'}
                </div>
              </div>
              <div>
                <div className="font-semibold text-slate-800">Último evento recebido</div>
                <div>
                  {currentEnvCfg.lastWebhookReceivedAt
                    ? new Date(currentEnvCfg.lastWebhookReceivedAt).toLocaleString('pt-BR')
                    : 'Nenhum evento ainda'}
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] px-5 py-2 bg-[#162947] hover:bg-[#1E3A63] disabled:opacity-60 text-white text-xs font-semibold rounded-xl"
            >
              {saving
                ? 'Salvando com criptografia...'
                : `Salvar credenciais (${selectedEnv === 'production' ? 'Produção' : 'Sandbox'})`}
            </button>

            <button
              type="button"
              onClick={handleTestConnection}
              disabled={testingConn}
              className="min-h-[42px] px-4 py-2 border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5"
            >
              <PlugZap className="w-3.5 h-3.5" />
              <span>{testingConn ? 'Testando conexão...' : 'Testar conexão'}</span>
            </button>

            <button
              type="button"
              onClick={handleTestWebhook}
              disabled={testingWebhook}
              className="min-h-[42px] px-4 py-2 border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{testingWebhook ? 'Testando recebimento...' : 'Testar recebimento'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Recent Webhook Events */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-bold text-slate-900">
            Eventos recentes recebidos ({config?.recentEvents.length ?? 0})
          </h3>
          <span className="text-[11px] text-slate-500">
            Persistidos antes do HTTP 200 · sem segredos
          </span>
        </div>

        {!config?.recentEvents || config.recentEvents.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            Nenhum evento registrado em <code className="font-mono-tabular">webhookEvents</code> ainda.
            Clique em <strong>Testar recebimento</strong> acima para validar a gravação.
          </p>
        ) : (
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2.5 px-3 font-semibold">Evento</th>
                  <th className="py-2.5 px-3 font-semibold">Ambiente</th>
                  <th className="py-2.5 px-3 font-semibold">Referência / Cobrança</th>
                  <th className="py-2.5 px-3 font-semibold">Resultado</th>
                  <th className="py-2.5 px-3 font-semibold">Data</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {config.recentEvents.map((ev) => {
                  const st = STATUS_LABELS[ev.processingStatus] ?? STATUS_LABELS.received;
                  return (
                    <tr key={ev.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900 font-mono-tabular">
                          {ev.eventType}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono-tabular">
                          {ev.eventId}
                          {ev.isTest ? ' · teste' : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-slate-700">
                        {ev.environment === 'production' ? 'Produção' : 'Sandbox'}
                      </td>
                      <td className="py-2.5 px-3 font-mono-tabular text-[11px] text-slate-700">
                        <div>{ev.externalReference || '—'}</div>
                        {ev.paymentId && <div className="text-slate-500">{ev.paymentId}</div>}
                        {ev.subscriptionId && <div className="text-slate-500">{ev.subscriptionId}</div>}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className={`font-semibold ${st.className}`}>{st.label}</div>
                        <div className="text-[11px] text-slate-500 max-w-md">{ev.outcomeMessage}</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono-tabular text-[11px] text-slate-500 whitespace-nowrap">
                        {new Date(ev.receivedAt).toLocaleString('pt-BR')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
