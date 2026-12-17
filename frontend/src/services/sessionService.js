import api from './api';

const sessionService = {
  complete: (id, actualDuration) =>
    api
      .post(
        `/sessions/${id}/complete`,
        actualDuration !== undefined ? { actualDuration } : {}
      )
      .then((r) => r.data),

  miss: (id) =>
    api.post(`/sessions/${id}/miss`).then((r) => r.data),

  reschedule: (id, { startTime, endTime }) =>
    api
      .put(`/sessions/${id}/reschedule`, { startTime, endTime })
      .then((r) => r.data),
};

export default sessionService;
