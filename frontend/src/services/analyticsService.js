import api from './api';

const analyticsService = {
  getOverview: (range = '30d') =>
    api.get('/analytics/overview', { params: { range } }).then((r) => r.data),
};

export default analyticsService;
