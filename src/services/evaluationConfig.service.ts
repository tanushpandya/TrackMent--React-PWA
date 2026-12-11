import { supabase } from './supabase';
import {
  DEFAULT_RVCE_EVALUATION_CONFIG,
  EvaluationConfigModel,
  PhaseConfigModel,
  PhaseDeliverableConfig,
  RubricCriterionConfig,
  normalizeScopeKey,
  pickBestMatch,
} from '../types/evaluationConfig';

function parseDeliverables(raw: unknown): PhaseDeliverableConfig[] {
  if (!Array.isArray(raw)) return [];
  const items: PhaseDeliverableConfig[] = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      items.push({ label: item, required: true });
    } else if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      items.push({
        ...(typeof obj.id === 'string' ? { id: obj.id } : {}),
        label: String(obj.label || obj.name || 'Deliverable'),
        ...(typeof obj.description === 'string' ? { description: obj.description } : {}),
        required: obj.required !== false,
        dueDate:
          typeof obj.due_date === 'string'
            ? obj.due_date
            : typeof obj.dueDate === 'string'
            ? obj.dueDate
            : null,
      });
    }
  }
  return items;
}

function parseRubrics(raw: unknown): RubricCriterionConfig[] {
  if (!Array.isArray(raw)) return [];
  const items: RubricCriterionConfig[] = [];
  raw.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const obj = item as Record<string, unknown>;
    const maxMarks = Number(obj.max_marks ?? obj.maxMarks ?? 0);
    items.push({
      key: String(obj.key || obj.id || `criterion_${idx + 1}`),
      label: String(obj.label || obj.name || obj.key || `Criterion ${idx + 1}`),
      maxMarks: Number.isFinite(maxMarks) ? maxMarks : 0,
      ...(obj.weight != null ? { weight: Number(obj.weight) } : {}),
      priorityOrder: Number(obj.priority_order ?? obj.priorityOrder ?? idx + 1),
    });
  });
  return items;
}

export function mapPhaseConfig(raw: Record<string, unknown>, idx: number): PhaseConfigModel {
  const phaseNumber = Number(raw.phase_number ?? raw.phaseNumber ?? idx + 1);
  const name = String(raw.name ?? raw.phase_name ?? `Phase ${phaseNumber}`);
  const shortName = String(raw.short_name ?? raw.shortName ?? `Phase ${phaseNumber}`);
  const maxMarks = Number(raw.max_marks ?? raw.maxMarks ?? 0);
  const weightPct = Number(raw.weight_pct ?? raw.weightPct ?? 0);
  const fallbackPhase =
    DEFAULT_RVCE_EVALUATION_CONFIG.phases[idx] || DEFAULT_RVCE_EVALUATION_CONFIG.phases[0];

  return {
    id: String(raw.id ?? `phase_${phaseNumber}`),
    phaseNumber,
    name,
    shortName,
    description: typeof raw.description === 'string' ? raw.description : undefined,
    maxMarks: Number.isFinite(maxMarks) ? maxMarks : 0,
    weightPct: Number.isFinite(weightPct) ? weightPct : 0,
    startDate: String(raw.start_date ?? raw.startDate ?? fallbackPhase.startDate),
    endDate: String(raw.end_date ?? raw.endDate ?? fallbackPhase.endDate),
    deliverables: parseDeliverables(raw.deliverables),
    rubrics: parseRubrics(raw.rubrics),
  };
}

export function mapEvaluationConfigRow(row: Record<string, unknown>): EvaluationConfigModel {
  const rawPhases = Array.isArray(row.phases) ? row.phases : [];
  const phases =
    rawPhases.length > 0
      ? rawPhases
          .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
          .map(mapPhaseConfig)
          .sort((a, b) => a.phaseNumber - b.phaseNumber)
      : DEFAULT_RVCE_EVALUATION_CONFIG.phases;

  return {
    scopeKey: normalizeScopeKey(String(row.scope_key ?? row.scopeKey ?? 'default')),
    title: String(row.title ?? DEFAULT_RVCE_EVALUATION_CONFIG.title),
    phases,
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : undefined,
  };
}

export class EvaluationConfigService {
  static async fetchAllConfigs(): Promise<EvaluationConfigModel[]> {
    const { data, error } = await supabase
      .from('evaluation_configs')
      .select('scope_key, title, phases, updated_at')
      .order('scope_key');

    if (error) {
      throw error;
    }

    if (!data || data.length === 0) {
      return [DEFAULT_RVCE_EVALUATION_CONFIG];
    }

    return data.map((row) => mapEvaluationConfigRow(row as Record<string, unknown>));
  }

  static async fetchEffectiveConfig(params: {
    branch?: string | null;
    semester?: number | null;
    projectCategory?: string | null;
  }): Promise<EvaluationConfigModel> {
    const configs = await this.fetchAllConfigs();
    return pickBestMatch(configs, params);
  }

  static serializePhasesPayload(phases: PhaseConfigModel[]): Array<Record<string, unknown>> {
    return phases.map((p, idx) => ({
      id: p.id || `phase_${idx + 1}`,
      phase_number: idx + 1,
      name: p.name.trim(),
      short_name: (p.shortName || `Phase ${idx + 1}`).trim(),
      description: p.description?.trim() || null,
      max_marks: Number(p.maxMarks) || 0,
      weight_pct: Number(p.weightPct) || 0,
      start_date: p.startDate,
      end_date: p.endDate,
      deliverables: p.deliverables.map((d) => ({
        ...(d.id ? { id: d.id } : {}),
        label: d.label.trim(),
        ...(d.description ? { description: d.description } : {}),
        required: d.required !== false,
        ...(d.dueDate ? { due_date: d.dueDate } : {}),
      })),
      rubrics: p.rubrics.map((r, rIdx) => ({
        key: r.key.trim(),
        label: r.label.trim(),
        max_marks: Number(r.maxMarks) || 0,
        ...(r.weight != null ? { weight: Number(r.weight) } : {}),
        priority_order: Number(r.priorityOrder ?? rIdx + 1),
      })),
    }));
  }

  static async upsertConfig(config: EvaluationConfigModel): Promise<EvaluationConfigModel> {
    const scopeKey = normalizeScopeKey(config.scopeKey);
    const { data, error } = await supabase.rpc('admin_upsert_evaluation_config_rpc', {
      p_scope_key: scopeKey,
      p_title: config.title.trim() || DEFAULT_RVCE_EVALUATION_CONFIG.title,
      p_phases: this.serializePhasesPayload(config.phases),
    });
    if (error) throw error;
    if (data && typeof data === 'object') {
      return mapEvaluationConfigRow(data as Record<string, unknown>);
    }
    return { ...config, scopeKey };
  }
}
