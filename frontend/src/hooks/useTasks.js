import { useCallback } from 'react';
import taskService from '../services/taskService';
import { useResource } from './useResource';

export function useTasks(filters = {}) {
  const filterKey = JSON.stringify(filters);
  const load = useCallback(() => taskService.getAll(JSON.parse(filterKey)), [filterKey]);
  const { data, loading, error, refetch } = useResource(load, 'Failed to load tasks');

  async function mutate(action, ...args) {
    const result = await action(...args);
    await refetch();
    return result;
  }

  return {
    tasks: data?.tasks ?? [], loading, error, refetch,
    createTask: (payload) => mutate(taskService.create, payload),
    updateTask: (id, payload) => mutate(taskService.update, id, payload),
    deleteTask: (id) => mutate(taskService.remove, id),
  };
}
