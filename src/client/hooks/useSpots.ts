import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import type { SpotCreateInput, SpotUpdateInput } from '../../shared/api';
import type { VisitStatus } from '../../shared/types';

/** 机位全量列表（§4：个人量级一次拉取 + 内存过滤） */
export function useSpots() {
  return useQuery({ queryKey: ['spots'], queryFn: () => api.listSpots() });
}

/** 回收站集合（已软删除机位） */
export function useTrashSpots(enabled: boolean) {
  return useQuery({
    queryKey: ['spots', 'trash'],
    queryFn: () => api.listSpots({ deleted: true }),
    enabled,
  });
}

export function useSpotMutations() {
  const qc = useQueryClient();
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['spots'] });
  };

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
  const restore = useMutation({
    mutationFn: (ids: string[]) => Promise.all(ids.map((id) => api.restoreSpot(id))),
    onSuccess: invalidate,
  });
  const purge = useMutation({
    mutationFn: (ids: string[]) => Promise.all(ids.map((id) => api.purgeSpot(id))),
    onSuccess: invalidate,
  });
  const setStatus = useMutation({
    mutationFn: ({ id, visitStatus }: { id: string; visitStatus: VisitStatus }) =>
      api.setSpotStatus(id, visitStatus),
    onSuccess: invalidate,
  });

  return { create, update, remove, restore, purge, setStatus };
}
