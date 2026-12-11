import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Sliders,
  Trash2,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import {
  EVALUATION_CONFIGS_QUERY_KEY,
  useEvaluationConfigs,
} from '../../hooks/useEvaluationConfigs';
import { EvaluationConfigService } from '../../services/evaluationConfig.service';
import {
  DEFAULT_RVCE_EVALUATION_CONFIG,
  EvaluationConfigModel,
  PhaseConfigModel,
  isValidScopeKey,
  normalizeScopeKey,
} from '../../types/evaluationConfig';
import { useToast } from '../../context/ToastContext';
import { formatUserError } from '../../utils/errorSanitizer';

function cloneConfigData(cfg: EvaluationConfigModel): EvaluationConfigModel {
  return JSON.parse(JSON.stringify(cfg)) as EvaluationConfigModel;
}

export const AdminEvaluationConfigPanel: React.FC = () => {
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const { data: allConfigs = [DEFAULT_RVCE_EVALUATION_CONFIG], isLoading } =
    useEvaluationConfigs();

  const [selectedScope, setSelectedScope] = useState<string>('default');
  const [draft, setDraft] = useState<EvaluationConfigModel>(() =>
    cloneConfigData(DEFAULT_RVCE_EVALUATION_CONFIG)
  );
  const [newScopeInput, setNewScopeInput] = useState('');
  const [cloneSourceScope, setCloneSourceScope] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const match = allConfigs.find(
      (c) => normalizeScopeKey(c.scopeKey) === normalizeScopeKey(selectedScope)
    );
    if (match) {
      setDraft(cloneConfigData(match));
    }
  }, [allConfigs, selectedScope]);

  const handleSelectScope = (scopeKey: string) => {
    setErrorMsg(null);
    setSelectedScope(scopeKey);
    const match = allConfigs.find(
      (c) => normalizeScopeKey(c.scopeKey) === normalizeScopeKey(scopeKey)
    );
    if (match) {
      setDraft(cloneConfigData(match));
    }
  };

  const handleCreateScope = () => {
    setErrorMsg(null);
    const normalized = normalizeScopeKey(newScopeInput);
    if (!isValidScopeKey(normalized)) {
      setErrorMsg(
        'Invalid scope key. Use "default", "SEM<1-8>" (e.g. SEM6), or "<BRANCH>_SEM<1-8>" (e.g. CSE_SEM6). ALL_SEM* is disallowed.'
      );
      return;
    }
    if (allConfigs.some((c) => normalizeScopeKey(c.scopeKey) === normalized)) {
      handleSelectScope(normalized);
      setNewScopeInput('');
      return;
    }
    const base = cloneConfigData(
      allConfigs.find((c) => c.scopeKey === selectedScope) || DEFAULT_RVCE_EVALUATION_CONFIG
    );
    base.scopeKey = normalized;
    base.title = `Evaluation Scheme (${normalized})`;
    setDraft(base);
    setSelectedScope(normalized);
    setNewScopeInput('');
  };

  const handleCloneFrom = () => {
    if (!cloneSourceScope) return;
    const src = allConfigs.find((c) => c.scopeKey === cloneSourceScope);
    if (!src) return;
    const cloned = cloneConfigData(src);
    cloned.scopeKey = draft.scopeKey;
    setDraft(cloned);
    setCloneSourceScope('');
    showToast(`Copied phases & rubrics from ${src.scopeKey} into ${draft.scopeKey}.`, 'info');
  };

  const handleResetDefault = () => {
    const reset = cloneConfigData(DEFAULT_RVCE_EVALUATION_CONFIG);
    reset.scopeKey = draft.scopeKey;
    reset.title =
      draft.scopeKey === 'default'
        ? DEFAULT_RVCE_EVALUATION_CONFIG.title
        : `RVCE Standard Scheme (${draft.scopeKey})`;
    setDraft(reset);
    setErrorMsg(null);
  };

  const updatePhase = (idx: number, patch: Partial<PhaseConfigModel>) => {
    setDraft((prev) => {
      const nextPhases = [...prev.phases];
      nextPhases[idx] = { ...nextPhases[idx], ...patch };
      return { ...prev, phases: nextPhases };
    });
  };

  const addPhase = () => {
    if (draft.phases.length >= 10) {
      showToast('Maximum 10 phases supported per scheme.', 'info');
      return;
    }
    const n = draft.phases.length + 1;
    const today = new Date().toISOString().split('T')[0];
    setDraft((prev) => ({
      ...prev,
      phases: [
        ...prev.phases,
        {
          id: `phase_${n}_${Date.now().toString(36)}`,
          phaseNumber: n,
          name: `Phase ${n}`,
          shortName: `Phase ${n}`,
          maxMarks: 20,
          weightPct: 0,
          startDate: `${today}T00:00:00+05:30`,
          endDate: `${today}T23:59:59+05:30`,
          deliverables: [{ label: `Phase ${n} Deliverable`, required: true }],
          rubrics: [{ key: `criterion_${n}_1`, label: 'Core Evaluation', maxMarks: 20, priorityOrder: 1 }],
        },
      ],
    }));
  };

  const removePhase = (idx: number) => {
    if (draft.phases.length <= 1) {
      showToast('At least one phase is required.', 'info');
      return;
    }
    setDraft((prev) => ({
      ...prev,
      phases: prev.phases
        .filter((_, i) => i !== idx)
        .map((p, i) => ({ ...p, phaseNumber: i + 1 })),
    }));
  };

  const handleSave = async () => {
    setErrorMsg(null);
    if (!isValidScopeKey(draft.scopeKey)) {
      setErrorMsg('Invalid scope key.');
      return;
    }
    if (draft.phases.length === 0) {
      setErrorMsg('Configure at least one evaluation phase.');
      return;
    }

    for (let i = 0; i < draft.phases.length; i++) {
      const ph = draft.phases[i];
      if (!ph.name.trim()) {
        setErrorMsg(`Phase ${i + 1} requires a name.`);
        return;
      }
      if (ph.maxMarks <= 0) {
        setErrorMsg(`${ph.name} max marks must be greater than 0.`);
        return;
      }
      if (ph.rubrics.length > 0) {
        const rubSum = ph.rubrics.reduce((acc, r) => acc + (Number(r.maxMarks) || 0), 0);
        if (Math.abs(rubSum - ph.maxMarks) > 0.01) {
          setErrorMsg(
            `${ph.name} rubric criteria sum (${rubSum}) must equal Phase max marks (${ph.maxMarks}).`
          );
          return;
        }
        const seenKeys = new Set<string>();
        for (const r of ph.rubrics) {
          if (!r.key.trim() || !r.label.trim()) {
            setErrorMsg(`${ph.name} has a rubric criterion missing key or label.`);
            return;
          }
          if (seenKeys.has(r.key.trim())) {
            setErrorMsg(`${ph.name} has duplicate rubric key "${r.key}".`);
            return;
          }
          seenKeys.add(r.key.trim());
        }
      }
    }

    setSaving(true);
    try {
      await EvaluationConfigService.upsertConfig(draft);
      await queryClient.invalidateQueries({ queryKey: EVALUATION_CONFIGS_QUERY_KEY });
      showToast(`Saved & published scheme "${draft.scopeKey}".`, 'success');
    } catch (err: unknown) {
      const msg = formatUserError(err, 'Failed to save evaluation configuration.');
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const totalSchemeMax = draft.phases.reduce((acc, p) => acc + (Number(p.maxMarks) || 0), 0);

  return (
    <div className="space-y-4">
      {/* Scope Controls Header */}
      <div className="surface-card p-4 space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Active Scope
              </label>
              <select
                value={draft.scopeKey}
                onChange={(e) => handleSelectScope(e.target.value)}
                disabled={isLoading}
                className="h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs font-bold text-[#0A2540]"
              >
                {allConfigs.map((cfg) => (
                  <option key={cfg.scopeKey} value={cfg.scopeKey}>
                    {cfg.scopeKey} — {cfg.title}
                  </option>
                ))}
                {!allConfigs.some((c) => c.scopeKey === draft.scopeKey) && (
                  <option value={draft.scopeKey}>{draft.scopeKey} (Unsaved)</option>
                )}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                New Scope Key (SEM6 or CSE_SEM6)
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newScopeInput}
                  onChange={(e) => setNewScopeInput(e.target.value.toUpperCase())}
                  placeholder="e.g. CSE_SEM6"
                  className="h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs font-mono text-[#0A2540] w-36"
                />
                <button
                  type="button"
                  onClick={handleCreateScope}
                  disabled={!newScopeInput.trim()}
                  className="h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B4D88] disabled:opacity-50"
                >
                  Create Scope
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Clone From Scope
              </label>
              <div className="flex items-center gap-1.5">
                <select
                  value={cloneSourceScope}
                  onChange={(e) => setCloneSourceScope(e.target.value)}
                  className="h-9 px-2.5 rounded-lg border border-[#D6E4EE] bg-white text-xs text-[#0A2540]"
                >
                  <option value="">Choose source...</option>
                  {allConfigs.map((c) => (
                    <option key={c.scopeKey} value={c.scopeKey}>
                      {c.scopeKey}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleCloneFrom}
                  disabled={!cloneSourceScope}
                  className="h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 disabled:opacity-50"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Clone</span>
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetDefault}
              className="h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset RVCE Default</span>
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="h-9 px-4 rounded-lg bg-[#0B4D88] hover:bg-[#093D6E] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>Save &amp; Publish</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-slate-100 items-center">
          <div className="md:col-span-8">
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              Scheme Title
            </label>
            <input
              type="text"
              value={draft.title}
              onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
              className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold text-[#0A2540]"
            />
          </div>
          <div className="md:col-span-4 flex items-center justify-end gap-2">
            <span className="px-3 py-1.5 rounded-lg bg-[#EAF4F7] border border-[#D6E4EE] text-xs font-mono font-bold text-[#0B4D88]">
              {draft.phases.length} Phases &middot; Total Max {totalSchemeMax}
            </span>
            <button
              type="button"
              onClick={addPhase}
              disabled={draft.phases.length >= 10}
              className="h-9 px-3 rounded-lg bg-[#328F81] hover:bg-[#277367] text-white text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Phase</span>
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {/* Phase Cards */}
      <div className="space-y-4">
        {draft.phases.map((phase, pIdx) => {
          const rubricSum = phase.rubrics.reduce((acc, r) => acc + (Number(r.maxMarks) || 0), 0);
          const sumValid =
            phase.rubrics.length === 0 || Math.abs(rubricSum - phase.maxMarks) < 0.01;

          return (
            <div key={phase.id} className="surface-card p-5 space-y-4">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded bg-[#0B4D88] text-white text-xs font-mono font-bold">
                    Phase {pIdx + 1}
                  </span>
                  <span className="text-xs font-bold text-[#0A2540]">{phase.name}</span>
                </div>
                <button
                  type="button"
                  onClick={() => removePhase(pIdx)}
                  disabled={draft.phases.length <= 1}
                  className="h-7 px-2.5 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-[#B34F5C] text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-40"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Remove</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="lg:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Phase Name
                  </label>
                  <input
                    type="text"
                    value={phase.name}
                    onChange={(e) => updatePhase(pIdx, { name: e.target.value })}
                    className="w-full h-8 px-2.5 rounded-lg border border-[#D6E4EE] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Max Marks
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={phase.maxMarks}
                    onChange={(e) => updatePhase(pIdx, { maxMarks: Number(e.target.value) || 0 })}
                    className="w-full h-8 px-2.5 rounded-lg border border-[#D6E4EE] text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Start Date
                  </label>
                  <input
                    type="date"
                    value={(phase.startDate || '').split('T')[0]}
                    onChange={(e) =>
                      updatePhase(pIdx, { startDate: `${e.target.value}T00:00:00+05:30` })
                    }
                    className="w-full h-8 px-2.5 rounded-lg border border-[#D6E4EE] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    End Date
                  </label>
                  <input
                    type="date"
                    value={(phase.endDate || '').split('T')[0]}
                    onChange={(e) =>
                      updatePhase(pIdx, { endDate: `${e.target.value}T23:59:59+05:30` })
                    }
                    className="w-full h-8 px-2.5 rounded-lg border border-[#D6E4EE] text-xs"
                  />
                </div>
              </div>

              {/* Deliverables */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Expected Deliverables ({phase.deliverables.length})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      updatePhase(pIdx, {
                        deliverables: [
                          ...phase.deliverables,
                          { label: 'New Deliverable', required: true },
                        ],
                      })
                    }
                    className="text-xs font-semibold text-[#0B4D88] hover:underline inline-flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" /> Add Deliverable
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {phase.deliverables.map((deliv, dIdx) => (
                    <div key={dIdx} className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={deliv.label}
                        onChange={(e) => {
                          const next = [...phase.deliverables];
                          next[dIdx] = { ...next[dIdx], label: e.target.value };
                          updatePhase(pIdx, { deliverables: next });
                        }}
                        className="flex-1 h-8 px-2.5 rounded-lg border border-[#D6E4EE] text-xs"
                      />
                      <button
                        type="button"
                        aria-label="Remove deliverable"
                        onClick={() =>
                          updatePhase(pIdx, {
                            deliverables: phase.deliverables.filter((_, i) => i !== dIdx),
                          })
                        }
                        className="p-1.5 text-slate-400 hover:text-[#B34F5C]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Rubrics */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <Sliders className="w-3.5 h-3.5 text-[#0B4D88]" />
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Rubric Criteria
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-1 ${
                        sumValid
                          ? 'bg-[#ECFDF5] text-[#15803D]'
                          : 'bg-[#FFF1F2] text-[#B34F5C]'
                      }`}
                    >
                      {sumValid ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                      Sum: {rubricSum} / {phase.maxMarks}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      updatePhase(pIdx, {
                        rubrics: [
                          ...phase.rubrics,
                          {
                            key: `criterion_${phase.rubrics.length + 1}`,
                            label: 'New Criterion',
                            maxMarks: 5,
                            priorityOrder: phase.rubrics.length + 1,
                          },
                        ],
                      })
                    }
                    className="text-xs font-semibold text-[#0B4D88] hover:underline inline-flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" /> Add Criterion
                  </button>
                </div>

                <div className="space-y-2">
                  {phase.rubrics.map((rub, rIdx) => (
                    <div
                      key={rIdx}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-slate-50 p-2 rounded-lg border border-slate-200"
                    >
                      <div className="sm:col-span-3">
                        <input
                          type="text"
                          value={rub.key}
                          onChange={(e) => {
                            const next = [...phase.rubrics];
                            next[rIdx] = {
                              ...next[rIdx],
                              key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'),
                            };
                            updatePhase(pIdx, { rubrics: next });
                          }}
                          placeholder="criterion_key"
                          className="w-full h-8 px-2 rounded border border-[#D6E4EE] bg-white text-xs font-mono"
                        />
                      </div>
                      <div className="sm:col-span-5">
                        <input
                          type="text"
                          value={rub.label}
                          onChange={(e) => {
                            const next = [...phase.rubrics];
                            next[rIdx] = { ...next[rIdx], label: e.target.value };
                            updatePhase(pIdx, { rubrics: next });
                          }}
                          placeholder="Criterion label"
                          className="w-full h-8 px-2 rounded border border-[#D6E4EE] bg-white text-xs"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <input
                          type="number"
                          min={0}
                          max={500}
                          value={rub.maxMarks}
                          onChange={(e) => {
                            const next = [...phase.rubrics];
                            next[rIdx] = { ...next[rIdx], maxMarks: Number(e.target.value) || 0 };
                            updatePhase(pIdx, { rubrics: next });
                          }}
                          className="w-full h-8 px-2 rounded border border-[#D6E4EE] bg-white text-xs font-mono"
                        />
                      </div>
                      <div className="sm:col-span-1">
                        <input
                          type="number"
                          min={1}
                          value={rub.priorityOrder}
                          onChange={(e) => {
                            const next = [...phase.rubrics];
                            next[rIdx] = {
                              ...next[rIdx],
                              priorityOrder: Number(e.target.value) || rIdx + 1,
                            };
                            updatePhase(pIdx, { rubrics: next });
                          }}
                          title="Hamilton-Hare tie-break priority"
                          className="w-full h-8 px-2 rounded border border-[#D6E4EE] bg-white text-xs font-mono"
                        />
                      </div>
                      <div className="sm:col-span-1 text-right">
                        <button
                          type="button"
                          aria-label="Delete criterion"
                          onClick={() =>
                            updatePhase(pIdx, {
                              rubrics: phase.rubrics.filter((_, i) => i !== rIdx),
                            })
                          }
                          className="p-1.5 text-slate-400 hover:text-[#B34F5C]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
