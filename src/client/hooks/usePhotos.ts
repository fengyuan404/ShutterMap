import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import type { PhotoUpdateInput } from '../../shared/api';

export function useSpotPhotos(spotId: string | null) {
  return useQuery({
    queryKey: ['photos', spotId],
    queryFn: () => api.listSpotPhotos(spotId as string),
    enabled: spotId != null,
  });
}

export function usePhotoMutations(spotId: string | null) {
  const qc = useQueryClient();
  const invalidate = () => {
    if (spotId) qc.invalidateQueries({ queryKey: ['photos', spotId] });
    qc.invalidateQueries({ queryKey: ['spots'] });
  };

  const upload = useMutation({
    mutationFn: (files: File[]) => api.uploadPhotos(spotId as string, files),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: PhotoUpdateInput }) =>
      api.updatePhoto(id, patch),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.deletePhoto(id),
    onSuccess: invalidate,
  });

  return { upload, update, remove };
}
