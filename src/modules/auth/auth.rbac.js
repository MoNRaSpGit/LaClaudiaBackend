export const ROLES = Object.freeze({
  ADMIN: 'admin',
  OPERARIO: 'operario',
  CAJA2: 'caja2'
});

export const PERMISSIONS = Object.freeze({
  SCANNER_PRODUCTS_READ: 'scanner.products.read',
  SCANNER_PRODUCT_CREATE: 'scanner.product.create',
  SCANNER_PRODUCT_UPDATE: 'scanner.product.update',
  SCANNER_LOOKUP_READ: 'scanner.lookup.read',
  SCANNER_SALE_CREATE: 'scanner.sale.create',
  CUSTOMER_READ: 'customer.read',
  CUSTOMER_CREATE: 'customer.create',
  CUSTOMER_DELETE: 'customer.delete',
  CUSTOMER_ACCOUNT_FLAG_UPDATE: 'customer.accountFlag.update',
  CUSTOMER_NAME_UPDATE: 'customer.name.update',
  CUSTOMER_PAYMENT_CREATE: 'customer.payment.create',
  SCANNER_RANKING_READ: 'scanner.ranking.read',
  SCANNER_INITIAL_CASH_READ: 'scanner.initialCash.read',
  SCANNER_INITIAL_CASH_UPDATE: 'scanner.initialCash.update',
  STOCK_REQUEST_CREATE: 'stock.request.create',
  STOCK_REQUEST_READ: 'stock.request.read',
  STOCK_REQUEST_UPDATE: 'stock.request.update',
  STOCK_REQUEST_RESOLVE: 'stock.request.resolve',
  SCANNER_DASHBOARD_READ: 'scanner.dashboard.read',
  SCANNER_PAYMENT_CREATE: 'scanner.payment.create',
  SCANNER_DASHBOARD_UPDATE: 'scanner.dashboard.update',
  SCANNER_CASH_DEPOSIT_CREATE: 'scanner.cashDeposit.create',
  SCANNER_CART_TRANSFER_CREATE: 'scanner.cartTransfer.create',
  SCANNER_CART_TRANSFER_MANAGE: 'scanner.cartTransfer.manage'
});

export const ROLE_PERMISSIONS = Object.freeze({
  [ROLES.ADMIN]: new Set([
    PERMISSIONS.SCANNER_PRODUCTS_READ,
    PERMISSIONS.SCANNER_PRODUCT_CREATE,
    PERMISSIONS.SCANNER_PRODUCT_UPDATE,
    PERMISSIONS.SCANNER_LOOKUP_READ,
    PERMISSIONS.SCANNER_SALE_CREATE,
    PERMISSIONS.CUSTOMER_READ,
    PERMISSIONS.CUSTOMER_CREATE,
    PERMISSIONS.CUSTOMER_DELETE,
    PERMISSIONS.CUSTOMER_ACCOUNT_FLAG_UPDATE,
    PERMISSIONS.CUSTOMER_NAME_UPDATE,
    PERMISSIONS.CUSTOMER_PAYMENT_CREATE,
    PERMISSIONS.SCANNER_RANKING_READ,
    PERMISSIONS.SCANNER_INITIAL_CASH_READ,
    PERMISSIONS.SCANNER_INITIAL_CASH_UPDATE,
    PERMISSIONS.STOCK_REQUEST_CREATE,
    PERMISSIONS.STOCK_REQUEST_READ,
    PERMISSIONS.STOCK_REQUEST_UPDATE,
    PERMISSIONS.STOCK_REQUEST_RESOLVE,
    PERMISSIONS.SCANNER_DASHBOARD_READ,
    PERMISSIONS.SCANNER_PAYMENT_CREATE,
    PERMISSIONS.SCANNER_DASHBOARD_UPDATE,
    PERMISSIONS.SCANNER_CASH_DEPOSIT_CREATE,
    PERMISSIONS.SCANNER_CART_TRANSFER_MANAGE
  ]),
  [ROLES.OPERARIO]: new Set([
    PERMISSIONS.SCANNER_PRODUCTS_READ,
    PERMISSIONS.SCANNER_PRODUCT_CREATE,
    PERMISSIONS.SCANNER_PRODUCT_UPDATE,
    PERMISSIONS.SCANNER_LOOKUP_READ,
    PERMISSIONS.SCANNER_SALE_CREATE,
    PERMISSIONS.CUSTOMER_READ,
    PERMISSIONS.CUSTOMER_CREATE,
    PERMISSIONS.CUSTOMER_PAYMENT_CREATE,
    PERMISSIONS.SCANNER_RANKING_READ,
    PERMISSIONS.SCANNER_INITIAL_CASH_READ,
    PERMISSIONS.SCANNER_INITIAL_CASH_UPDATE,
    PERMISSIONS.STOCK_REQUEST_CREATE,
    PERMISSIONS.STOCK_REQUEST_READ,
    PERMISSIONS.STOCK_REQUEST_UPDATE,
    PERMISSIONS.STOCK_REQUEST_RESOLVE,
    PERMISSIONS.SCANNER_PAYMENT_CREATE,
    PERMISSIONS.SCANNER_CART_TRANSFER_MANAGE
  ]),
  // Caja 2 solo escanea/arma el carrito y lo manda a Caja 1 - no cobra, no
  // ve clientes ni reportes.
  [ROLES.CAJA2]: new Set([
    PERMISSIONS.SCANNER_PRODUCTS_READ,
    PERMISSIONS.SCANNER_PRODUCT_CREATE,
    PERMISSIONS.SCANNER_PRODUCT_UPDATE,
    PERMISSIONS.SCANNER_LOOKUP_READ,
    PERMISSIONS.SCANNER_CART_TRANSFER_CREATE,
    // Mismo checkout que Caja 1: necesita poder buscar clientes para
    // puntos y para cuenta corriente (no crea ni edita clientes, eso sigue
    // siendo la pantalla de Clientes).
    PERMISSIONS.CUSTOMER_READ,
    // Necesario para leer el turno activo (si no hay turno abierto, Caja 2
    // tampoco puede escanear) - el mismo permiso tambien habilita /sales,
    // pero la UI de Caja 2 nunca muestra "Cobrar", asi que en la practica no
    // lo usa.
    PERMISSIONS.SCANNER_SALE_CREATE
  ])
});

export function roleHasPermission(role, permission) {
  const normalizedRole = String(role || '').trim().toLowerCase();
  const normalizedPermission = String(permission || '').trim();

  if (!normalizedRole || !normalizedPermission) {
    return false;
  }

  const allowedPermissions = ROLE_PERMISSIONS[normalizedRole];
  if (!allowedPermissions) {
    return false;
  }

  return allowedPermissions.has(normalizedPermission);
}
