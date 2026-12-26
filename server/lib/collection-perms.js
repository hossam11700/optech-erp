'use strict';

// Collection → sidebar-module permission mapping shared by the generic data API
// (server/routes/data.js) and the AI agent tools (server/routes/ai-agent.js)
// so both surfaces enforce the same server-side RBAC.
//
// Purchases-related collections map onto the 'purchases' module; CRM records
// (leads/activities) onto 'crm'; todos onto 'dashboard'.

const COLLECTION_MODULE = {
  invoices: 'invoices',
  receipts: 'receipts',
  customers: 'customers',
  quotations: 'quotations',
  leads: 'crm',
  activities: 'crm',
  inventory: 'inventory',
  inventory_movements: 'inventory',
  suppliers: 'suppliers',
  purchase_invoices: 'purchases',
  purchase_orders: 'purchase_orders',
  image_library: 'images',
  todos: 'dashboard',
  dispatch_notes: 'dispatch_notes',
  wa_appointments: 'whatsapp',
  wa_quotation_sends: 'whatsapp'
};

// Roles with write rights regardless of module permissions (managers are
// operational by default; admins bypass every check).
const WRITE_ANY_ROLES = new Set(['admin', 'manager']);

function moduleFor(collection) {
  return COLLECTION_MODULE[collection] || collection;
}

function canWriteCollection(user, collection) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (WRITE_ANY_ROLES.has(user.role)) return true;
  const perms = user.permissions || {};
  return !!perms[moduleFor(collection)];
}

module.exports = { COLLECTION_MODULE, WRITE_ANY_ROLES, moduleFor, canWriteCollection };
