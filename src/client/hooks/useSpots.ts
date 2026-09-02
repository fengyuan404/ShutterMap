import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import type { SpotCreateInput, SpotUpdateInput } from '../../shared/api';

/** 机位全量列表（§4：个人量级一次拉取 + 内存过滤） */
export function useSpots() {
  return useQuery({ queryKey: ['spots'], queryFn: () => api.listSpots() });
}

export function useSpotMutations() {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: ['spots'] });

  const create = useMutation({
    mutationFn: (input: SpotCreateInput) => api.createSpot(input),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: SpotUpdateInput }) =>
      api.updateSpot(id, patch),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.deleteSpot(id),
    onSuccess: invalidate,
  });

  return { create, update, remove };
}
