export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'SunMedX Biomedical Engineering CMMS API',
    version: '1.0.0',
    description:
      'REST API for medical equipment lifecycle management, work orders with CAPA enforcement gates, preventive maintenance triggers, calibration certificates, AMC/CMC vendor portal, and accreditation readiness scoring.',
  },
  servers: [{ url: '/api/v1', description: 'SunMedX API v1' }],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'HMAC-Token' },
    },
  },
  security: [{ bearerAuth: [] }],
  paths: {
    '/auth/status': { get: { summary: 'Check workspace claim status', security: [], responses: { '200': { description: 'Auth status' } } } },
    '/auth/bootstrap': { post: { summary: 'First-run Super Admin workspace claim', security: [], responses: { '200': { description: 'Signed Bearer token' } } } },
    '/auth/login': { post: { summary: 'Authenticate user with email & password', security: [], responses: { '200': { description: 'Signed Bearer token' } } } },
    '/assets': {
      get: { summary: 'List medical assets with search and filters', responses: { '200': { description: 'Array of assets' } } },
      post: { summary: 'Onboard new biomedical asset', responses: { '201': { description: 'Created asset' } } },
    },
    '/assets/{id}': {
      get: { summary: 'Get asset profile, service history timeline, calibrations & contract', responses: { '200': { description: 'Asset detail' } } },
      put: { summary: 'Update asset record', responses: { '200': { description: 'Updated asset' } } },
      delete: { summary: 'Decommission/remove asset', responses: { '200': { description: 'Deleted asset' } } },
    },
    '/work-orders': {
      get: { summary: 'List work orders (vendor-scoped for VENDOR role)', responses: { '200': { description: 'Work orders list' } } },
      post: { summary: 'Create work order with auto-priority & SLA deadline', responses: { '201': { description: 'Created work order' } } },
    },
    '/work-orders/{id}': {
      get: { summary: 'Get work order detail with linked CAPA record', responses: { '200': { description: 'Work order detail' } } },
      put: { summary: 'Update work order status, findings, parts, or labor hours', responses: { '200': { description: 'Updated work order' } } },
    },
    '/work-orders/{id}/capa': {
      post: { summary: 'Create or update 5-Why CAPA record for work order', responses: { '200': { description: 'Saved CAPA record' } } },
    },
    '/work-orders/{id}/close': {
      post: { summary: 'Close work order (enforces server-side CAPA gate)', responses: { '200': { description: 'Closed work order' }, '422': { description: 'CAPA gate blocked closure' } } },
    },
    '/pm-schedules': {
      get: { summary: 'List preventive maintenance schedules', responses: { '200': { description: 'PM schedules' } } },
      post: { summary: 'Create preventive maintenance schedule', responses: { '201': { description: 'Created PM schedule' } } },
    },
    '/pm-schedules/{id}/execute': {
      post: { summary: 'Execute guided PM checklist with digital sign-off', responses: { '200': { description: 'PM execution recorded' } } },
    },
    '/calibrations': {
      get: { summary: 'List calibration records', responses: { '200': { description: 'Calibration list' } } },
      post: { summary: 'Record calibration measurement & evaluate clinical block', responses: { '201': { description: 'Created calibration' } } },
    },
    '/calibrations/{id}/upload-certificate': {
      post: { summary: 'Upload calibration certificate artifact', responses: { '200': { description: 'Certificate stored' } } },
    },
    '/contracts': {
      get: { summary: 'List AMC/CMC contracts with expiry indicators', responses: { '200': { description: 'Contracts list' } } },
      post: { summary: 'Create AMC/CMC contract', responses: { '201': { description: 'Created contract' } } },
    },
    '/vendor-portal/work-orders': {
      get: { summary: 'Vendor-sandboxed assigned work orders and covered assets', responses: { '200': { description: 'Scoped vendor payload' } } },
    },
    '/compliance/score': {
      get: { summary: 'Compute accreditation readiness score across NABH, JCI, TJC, CDSCO', responses: { '200': { description: 'Compliance score summary' } } },
    },
    '/compliance/binder': {
      get: { summary: 'Generate accreditation compliance evidence binder', responses: { '200': { description: 'Binder payload' } } },
    },
    '/dashboard/kpis': {
      get: { summary: 'Calculate MTBF, MTTR, PM compliance rate, fleet ageing & technician KPIs', responses: { '200': { description: 'KPI dashboard payload' } } },
    },
  },
};
