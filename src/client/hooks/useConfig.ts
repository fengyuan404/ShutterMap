import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';

/** 运行时配置（部署期固定，会话内不重复请求） */
export function useAppConfig() {
  return useQuery({
    queryKey: ['config'],
    queryFn: () => api.getAppConfig(),
    staleTime: Infinity,
  });
}
