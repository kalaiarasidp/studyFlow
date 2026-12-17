import api from './api';

const availabilityService = {
  get: () =>
    api.get('/users/availability').then((r) => r.data),

  update: (payload) =>
    api.put('/users/availability', payload).then((r) => r.data),
};

export default availabilityService;
