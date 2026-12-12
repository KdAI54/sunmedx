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
    '/call-logs': {
      get: { summary: 'List Call Log & NABH Complaint Register entries with KPI metrics', responses: { '200': { description: 'Call logs list & summary' } } },
      post: { summary: 'Log a new clinical equipment breakdown or service call', responses: { '201': { description: 'Created call log entry' } } },
    },
    '/call-logs/{id}': {
      get: { summary: 'Get call log detail, audit timeline, linked asset & 90-day repeat complaints', responses: { '200': { description: 'Call log detail' } } },
      put: { summary: 'Update call log, add note, resolve at call, or close (blocked once Closed)', responses: { '200': { description: 'Updated call log' }, '409': { description: 'Closed call cannot be edited' } } },
    },
    '/call-logs/{id}/acknowledge': {
      post: { summary: 'Acknowledge call log and record response time', responses: { '200': { description: 'Acknowledged call log' } } },
    },
    '/call-logs/{id}/convert': {
      post: { summary: 'Convert call log into linked Work Order preserving CAPA gates', responses: { '201': { description: 'Converted call log & created work order' } } },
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
    '/demo-requests': {
      post: { summary: 'Submit landing page Book a Demo & Contact inquiry (public, rate-limited)', security: [], responses: { '201': { description: 'Lead reference confirmation' } } },
      get: { summary: 'List SaaS purchase leads (SUPER_ADMIN only)', responses: { '200': { description: 'Leads list & summary' } } },
    },
    '/demo-requests/{id}': {
      get: { summary: 'Get lead profile and follow-up timeline notes (SUPER_ADMIN only)', responses: { '200': { description: 'Lead detail & notes' } } },
      patch: { summary: 'Update lead pipeline status or assigned owner (SUPER_ADMIN only)', responses: { '200': { description: 'Updated lead' } } },
    },
    '/demo-requests/{id}/notes': {
      post: { summary: 'Add timestamped follow-up note to lead timeline (SUPER_ADMIN only)', responses: { '201': { description: 'Created follow-up note' } } },
    },
    '/demo-requests/{id}/resend-alert': {
      post: { summary: 'Retry instant email alert dispatch for an inbound lead (SUPER_ADMIN only)', responses: { '200': { description: 'Updated alert delivery state' } } },
    },
    '/branding/resolve': {
      get: { summary: 'Resolve white-label branding by custom domain', security: [], responses: { '200': { description: 'Tenant branding payload' } } },
    },
    '/platform/overview': {
      get: { summary: 'SaaS Super Admin overview metrics, clients, plans, invoices & gateway config', responses: { '200': { description: 'Platform overview' } } },
    },
    '/platform/clients': {
      post: { summary: 'Provision new white-label SaaS hospital client (SUPER_ADMIN only)', responses: { '201': { description: 'Created SaaS client' } } },
    },
    '/platform/leads/{id}/convert': {
      post: { summary: 'Convert inbound purchase lead into a white-label SaaS client tenant', responses: { '201': { description: 'Converted client & updated lead' } } },
    },
    '/platform/clients/{id}/branding': {
      put: { summary: 'Update white-label brand name, logo, colors, and custom domain', responses: { '200': { description: 'Updated branding' } } },
    },
    '/platform/clients/{id}/rbac': {
      put: { summary: 'Update tenant RBAC role allow-list, module access, and asset/user quotas', responses: { '200': { description: 'Updated RBAC policy' } } },
    },
    '/platform/plans': {
      post: { summary: 'Create SaaS subscription tier', responses: { '201': { description: 'Created plan' } } },
    },
    '/platform/plans/{id}': {
      put: { summary: 'Update SaaS subscription tier pricing and limits', responses: { '200': { description: 'Updated plan' } } },
    },
    '/platform/gateways': {
      put: { summary: 'Configure Razorpay and Stripe gateway modes and currencies', responses: { '200': { description: 'Updated gateway settings' } } },
    },
    '/platform/billing/checkout': {
      post: { summary: 'Create Razorpay order or Stripe checkout session invoice for a client', responses: { '201': { description: 'Generated checkout order & invoice' } } },
    },
    '/platform/billing/invoices/{id}/mark-paid': {
      post: { summary: 'Mark SaaS subscription invoice paid and activate tenant plan', responses: { '200': { description: 'Paid invoice' } } },
    },
    '/webhooks/razorpay': {
      post: { summary: 'Razorpay HMAC-verified payment capture webhook', security: [], responses: { '200': { description: 'Webhook processed' } } },
    },
    '/webhooks/stripe': {
      post: { summary: 'Stripe HMAC-verified checkout session webhook', security: [], responses: { '200': { description: 'Webhook processed' } } },
    },
  },
};
