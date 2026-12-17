import { useState } from 'react';
import scheduleService from '../services/scheduleService';
import sessionService from '../services/sessionService';
import { useResource } from './useResource';

export function useSchedule() {
  const { data, loading, error, refetch } = useResource(scheduleService.getCurrent, 'Failed to load schedule');
  const [generating, setGenerating] = useState(false);
  const [actionError, setActionError] = useState('');

  async function generateWith(action) {
    setGenerating(true);
    setActionError('');
    try {
      await action();
      return await refetch();
    } catch (err) {
      setActionError(err.response?.data?.message ?? 'Failed to update schedule');
      throw err;
    } finally {
      setGenerating(false);
    }
  }

  async function record(action, ...args) {
    const response = await action(...args);
    setActionError(response.scheduleWarning ?? '');
    await refetch();
    return response;
  }

  return {
    schedule: data?.schedule ?? null,
    sessions: data?.sessions ?? [],
    warnings: data?.warnings ?? [],
    infeasibleTasks: data?.infeasibleTasks ?? [],
    loading, generating, error, actionError, refetch,
    generate: () => generateWith(scheduleService.generate),
    regenerate: () => generateWith(scheduleService.regenerate),
    completeSession: (...args) => record(sessionService.complete, ...args),
    missSession: (...args) => record(sessionService.miss, ...args),
    rescheduleSession: (...args) => record(sessionService.reschedule, ...args),
  };
}
