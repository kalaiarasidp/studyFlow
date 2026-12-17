import api from './api';

const scheduleService = {
  getCurrent: () =>
    api.get('/schedules/current').then((r) => r.data),

  generate: () =>
    api.post('/schedules/generate').then((r) => r.data),

  regenerate: () =>
    api.post('/schedules/regenerate').then((r) => r.data),

  getHistory: () =>
    api.get('/schedules/history').then((r) => r.data),
};

export default scheduleService;
