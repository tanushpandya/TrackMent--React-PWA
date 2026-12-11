import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { EvaluationConfigService } from '../services/evaluationConfig.service';
import {
  DEFAULT_RVCE_EVALUATION_CONFIG,
  EvaluationConfigModel,
  pickBestMatch,
} from '../types/evaluationConfig';

export const EVALUATION_CONFIGS_QUERY_KEY = ['evaluation_configs'] as const;

export function useEvaluationConfigs() {
  return useQuery<EvaluationConfigModel[]>({
    queryKey: EVALUATION_CONFIGS_QUERY_KEY,
    queryFn: () => EvaluationConfigService.fetchAllConfigs(),
    staleTime: 5 * 60 * 1000,
    placeholderData: [DEFAULT_RVCE_EVALUATION_CONFIG],
  });
}

export function useEffectiveEvaluationConfig(params: {
  branch?: string | null;
  semester?: number | null;
  projectCategory?: string | null;
}): {
  config: EvaluationConfigModel;
  isLoading: boolean;
  refetch: () => void;
} {
  const { data: configs = [DEFAULT_RVCE_EVALUATION_CONFIG], isLoading, refetch } =
    useEvaluationConfigs();

  const branch = params.branch ?? null;
  const semester = params.semester ?? null;
  const projectCategory = params.projectCategory ?? null;

  const config = useMemo(
    () => pickBestMatch(configs, { branch, semester, projectCategory }),
    [configs, branch, semester, projectCategory]
  );

  return { config, isLoading, refetch };
}
