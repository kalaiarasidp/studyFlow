import api from './api';

const taskService = {
  getAll: (params = {}) =>
    api.get('/tasks', { params }).then((r) => r.data),

  getById: (id) =>
    api.get(`/tasks/${id}`).then((r) => r.data.task),

  create: (payload) =>
    api.post('/tasks', payload).then((r) => r.data.task),

  update: (id, payload) =>
    api.put(`/tasks/${id}`, payload).then((r) => r.data.task),

  remove: (id) =>
    api.delete(`/tasks/${id}`).then((r) => r.data),
};

export default taskService;
