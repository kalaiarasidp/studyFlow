import { useCallback } from 'react';
import analyticsService from '../services/analyticsService';
import { useResource } from './useResource';

export function useAnalytics(range = '30d') {
  const load = useCallback(() => analyticsService.getOverview(range), [range]);
  return useResource(load, 'Failed to load analytics');
}
