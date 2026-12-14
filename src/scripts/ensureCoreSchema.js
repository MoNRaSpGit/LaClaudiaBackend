import { getPool } from '../config/db.js';
import { env } from '../config/env.js';
import { fileURLToPath } from 'node:url';
import { buildScryptHash } from '../modules/auth/auth.model.js';

async function indexExists(pool, tableName, indexName) {
  const [rows] = await pool.query(
    `
      SELECT COUNT(*) AS count
      FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = ?
        AND INDEX_NAME = ?
    `,
    [tableName, indexName]
  );

  return Boolean(rows[0]?.count);
}

async function foreignKeyExists(pool, tableName, foreignKeyName) {
  const [rows] = await pool.query(
    `
      SELECT COUNT(*) AS count
      FROM information_schema.TABLE_CONSTRAINTS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = ?
        AND CONSTRAINT_NAME = ?
        AND CONSTRAINT_TYPE = 'FOREIGN KEY'
    `,
    [tableName, foreignKeyName]
  );

  return Boolean(rows[0]?.count);
}

async function columnExists(pool, tableName, columnName) {
  const [rows] = await pool.query(
    `
      SELECT COUNT(*) AS count
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = ?
        AND COLUMN_NAME = ?
    `,
    [tableName, columnName]
  );

  return Boolean(rows[0]?.count);
}

async function getColumnType(pool, tableName, columnName) {
  const [rows] = await pool.query(
    `
      SELECT COLUMN_TYPE AS columnType
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = ?
        AND COLUMN_NAME = ?
      LIMIT 1
    `,
    [tableName, columnName]
  );

  return String(rows[0]?.columnType || '').trim().toLowerCase();
}

async function ensureIndex(pool, tableName, indexName, indexSql) {
  const exists = await indexExists(pool, tableName, indexName);
  if (exists) {
    console.log(`[core-schema] ${indexName} ya existe`);
    return;
  }

  await pool.query(indexSql);
  console.log(`[core-schema] ${indexName} creado`);
}

async function ensureForeignKey(pool, tableName, foreignKeyName, fkSql) {
  const exists = await foreignKeyExists(pool, tableName, foreignKeyName);
  if (exists) {
    console.log(`[core-schema] ${foreignKeyName} ya existe`);
    return;
  }

  await pool.query(fkSql);
  console.log(`[core-schema] ${foreignKeyName} creado`);
}

async function ensureColumn(pool, tableName, columnName, columnSql) {
  const exists = await columnExists(pool, tableName, columnName);
  if (exists) {
    console.log(`[core-schema] ${tableName}.${columnName} ya existe`);
    return;
  }

  await pool.query(columnSql);
  console.log(`[core-schema] ${tableName}.${columnName} creado`);
}

// Agrega el rol 'caja2' al enum de auth_users sin tocar los usuarios
// existentes (admin/operario siguen funcionando igual).
async function ensureAuthUsersRoleCaja2Enum(pool) {
  const currentType = await getColumnType(pool, 'auth_users', 'role');
  const expectedType = "enum('admin','operario','caja2')";

  if (currentType === expectedType) {
    console.log('[core-schema] auth_users.role tipo OK');
    return;
  }

  await pool.query(`
    ALTER TABLE auth_users
    MODIFY COLUMN role ENUM('admin', 'operario', 'caja2')
    NOT NULL DEFAULT 'operario'
  `);
  console.log('[core-schema] auth_users.role ajustado (agregado caja2)');
}

// Caja 2 ahora manda una venta completa para aprobar (no solo items sueltos):
// medio de pago, cliente y puntos. Caja 1/admin aprueban o rechazan, y un
// rechazo se puede reaprobar despues desde Panel de Control.
async function ensureScannerCartTransferApprovalColumns(pool) {
  await ensureColumn(
    pool,
    'scanner_cart_transfers',
    'payment_method',
    `
      ALTER TABLE scanner_cart_transfers
      ADD COLUMN payment_method ENUM('efectivo', 'tarjeta', 'cuenta') NULL
      AFTER total_amount
    `
  );
  await ensureColumn(
    pool,
    'scanner_cart_transfers',
    'customer_id',
    `
      ALTER TABLE scanner_cart_transfers
      ADD COLUMN customer_id BIGINT UNSIGNED NULL
      AFTER payment_method
    `
  );
  await ensureColumn(
    pool,
    'scanner_cart_transfers',
    'points_used',
    `
      ALTER TABLE scanner_cart_transfers
      ADD COLUMN points_used INT UNSIGNED NOT NULL DEFAULT 0
      AFTER customer_id
    `
  );
  await ensureColumn(
    pool,
    'scanner_cart_transfers',
    'sale_id',
    `
      ALTER TABLE scanner_cart_transfers
      ADD COLUMN sale_id BIGINT UNSIGNED NULL
      AFTER accepted_by_user_id
    `
  );
  await ensureColumn(
    pool,
    'scanner_cart_transfers',
    'rejected_by_user_id',
    `
      ALTER TABLE scanner_cart_transfers
      ADD COLUMN rejected_by_user_id BIGINT UNSIGNED NULL
      AFTER sale_id
    `
  );
  await ensureColumn(
    pool,
    'scanner_cart_transfers',
    'rejected_at',
    `
      ALTER TABLE scanner_cart_transfers
      ADD COLUMN rejected_at DATETIME NULL
      AFTER rejected_by_user_id
    `
  );
  // Solo para reimprimir el ticket con el vuelto correcto al aprobar - no se
  // usa para nada contable (la plata ya la recibio Caja 2 en el momento).
  await ensureColumn(
    pool,
    'scanner_cart_transfers',
    'change_due',
    `
      ALTER TABLE scanner_cart_transfers
      ADD COLUMN change_due DECIMAL(12,2) NULL
      AFTER points_used
    `
  );
  // Igual que change_due: solo para el ticket, muestra cuanto puso el
  // cliente ademas de cuanto vuelto se le dio.
  await ensureColumn(
    pool,
    'scanner_cart_transfers',
    'cash_received',
    `
      ALTER TABLE scanner_cart_transfers
      ADD COLUMN cash_received DECIMAL(12,2) NULL
      AFTER change_due
    `
  );
}

async function ensureSalesTicketPaymentMethodColumn(pool) {
  await ensureColumn(
    pool,
    'sales_tickets',
    'sale_payment_method',
    `
      ALTER TABLE sales_tickets
      ADD COLUMN sale_payment_method ENUM('efectivo', 'tarjeta', 'cuenta')
      NOT NULL DEFAULT 'efectivo'
      AFTER user_id
    `
  );

  const currentType = await getColumnType(pool, 'sales_tickets', 'sale_payment_method');
  const expectedType = "enum('efectivo','tarjeta','cuenta')";

  if (currentType === expectedType) {
    console.log('[core-schema] sales_tickets.sale_payment_method tipo OK');
    return;
  }

  await pool.query(`
    UPDATE sales_tickets
    SET sale_payment_method = 'tarjeta'
    WHERE sale_payment_method IN ('debito', 'credito')
  `);

  await pool.query(`
    ALTER TABLE sales_tickets
    MODIFY COLUMN sale_payment_method ENUM('efectivo', 'tarjeta', 'cuenta')
    NOT NULL DEFAULT 'efectivo'
  `);
  console.log('[core-schema] sales_tickets.sale_payment_method ajustado');
}

async function ensureSalesTicketCustomerColumn(pool) {
  await ensureColumn(
    pool,
    'sales_tickets',
    'customer_id',
    `
      ALTER TABLE sales_tickets
      ADD COLUMN customer_id BIGINT UNSIGNED NULL
      AFTER user_id
    `
  );
}

async function ensureSalesTicketShiftColumn(pool) {
  await ensureColumn(
    pool,
    'sales_tickets',
    'shift_id',
    `
      ALTER TABLE sales_tickets
      ADD COLUMN shift_id BIGINT UNSIGNED NULL
      AFTER customer_id
    `
  );
}

async function ensureSalesTicketItemsThumbnailWide(pool) {
  const currentType = await getColumnType(pool, 'sales_ticket_items', 'thumbnail_url');
  if (currentType && currentType !== 'text') {
    console.log('[core-schema] sales_ticket_items.thumbnail_url ya es', currentType);
    return;
  }
  // TEXT (64 KB) no alcanza para una miniatura en base64: se pasa a MEDIUMTEXT (16 MB).
  await pool.query('ALTER TABLE sales_ticket_items MODIFY thumbnail_url MEDIUMTEXT NULL');
  console.log('[core-schema] sales_ticket_items.thumbnail_url ampliado a MEDIUMTEXT');
}

async function ensureScannerShiftOpeningCashColumn(pool) {
  await ensureColumn(
    pool,
    'scanner_shifts',
    'opening_cash',
    `
      ALTER TABLE scanner_shifts
      ADD COLUMN opening_cash DECIMAL(12,2) NOT NULL DEFAULT 0
      AFTER opened_at
    `
  );
}

async function ensureCustomerAccountPaymentCoveredItemsColumn(pool) {
  await ensureColumn(
    pool,
    'customer_account_payments',
    'covered_items_snapshot',
    `
      ALTER TABLE customer_account_payments
      ADD COLUMN covered_items_snapshot TEXT NULL
      AFTER notes
    `
  );
}

async function ensureCustomerLoyaltyPointsBalanceColumn(pool) {
  await ensureColumn(
    pool,
    'customers',
    'loyalty_points_balance',
    `
      ALTER TABLE customers
      ADD COLUMN loyalty_points_balance INT NOT NULL DEFAULT 0
      AFTER notes
    `
  );
}

// DEFAULT 1 a proposito: a los clientes que ya existen hoy (todos venian
// operando como clientes de cuenta corriente) este ALTER los deja habilitados
// sin tocar nada. Los clientes nuevos de ahora en mas arrancan deshabilitados
// a proposito - el alta explicita manda 0 salvo que se tilde lo contrario.
async function ensureCustomerAllowsAccountSalesColumn(pool) {
  await ensureColumn(
    pool,
    'customers',
    'allows_account_sales',
    `
      ALTER TABLE customers
      ADD COLUMN allows_account_sales TINYINT(1) NOT NULL DEFAULT 1
      AFTER loyalty_points_balance
    `
  );
}

// Nullable a proposito: los clientes que ya existen hoy no tienen cedula
// cargada. El alta de clientes nuevos la exige desde la capa de validacion
// (normalizeCustomerCreatePayload), no desde una restriccion NOT NULL aca -
// asi no hace falta backfillear nada para los clientes viejos.
async function ensureCustomerCedulaColumn(pool) {
  await ensureColumn(
    pool,
    'customers',
    'cedula',
    `
      ALTER TABLE customers
      ADD COLUMN cedula VARCHAR(20) NULL
      AFTER phone
    `
  );
}

async function ensureSalesTicketLoyaltyColumns(pool) {
  await ensureColumn(
    pool,
    'sales_tickets',
    'points_used',
    `
      ALTER TABLE sales_tickets
      ADD COLUMN points_used INT UNSIGNED NOT NULL DEFAULT 0
      AFTER total_amount
    `
  );

  await ensureColumn(
    pool,
    'sales_tickets',
    'points_earned',
    `
      ALTER TABLE sales_tickets
      ADD COLUMN points_earned INT UNSIGNED NOT NULL DEFAULT 0
      AFTER points_used
    `
  );
}

async function ensureTables(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS auth_users (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      username VARCHAR(80) NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      display_name VARCHAR(120) NULL,
      role ENUM('admin', 'operario') NOT NULL DEFAULT 'operario',
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);
  console.log('[core-schema] tabla auth_users lista');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS auth_sessions (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      user_id BIGINT UNSIGNED NOT NULL,
      token_hash CHAR(64) NOT NULL,
      expires_at DATETIME NOT NULL,
      last_seen_at DATETIME NULL,
      revoked_at DATETIME NULL,
      user_agent VARCHAR(255) NULL,
      ip_address VARCHAR(64) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);
  console.log('[core-schema] tabla auth_sessions lista');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS sales_tickets (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      external_id VARCHAR(64) NULL,
      user_id BIGINT UNSIGNED NULL,
      customer_id BIGINT UNSIGNED NULL,
      shift_id BIGINT UNSIGNED NULL,
      sale_payment_method ENUM('efectivo', 'tarjeta', 'cuenta') NOT NULL DEFAULT 'efectivo',
      total_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
      items_count INT UNSIGNED NOT NULL DEFAULT 0,
      status ENUM('confirmed', 'cancelled') NOT NULL DEFAULT 'confirmed',
      notes VARCHAR(255) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);
  console.log('[core-schema] tabla sales_tickets lista');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS scanner_shifts (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      business_date DATE NOT NULL,
      shift_type ENUM('manana', 'tarde', 'noche') NOT NULL,
      status ENUM('open', 'closed') NOT NULL DEFAULT 'open',
      opened_by_user_id BIGINT UNSIGNED NULL,
      closed_by_user_id BIGINT UNSIGNED NULL,
      opened_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      opening_cash DECIMAL(12,2) NOT NULL DEFAULT 0,
      closed_at DATETIME NULL,
      sales_total DECIMAL(12,2) NOT NULL DEFAULT 0,
      sales_count INT UNSIGNED NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY ux_scanner_shifts_business_date_type (business_date, shift_type)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);
  console.log('[core-schema] tabla scanner_shifts lista');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS sales_ticket_items (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      sale_id BIGINT UNSIGNED NOT NULL,
      product_id BIGINT UNSIGNED NULL,
      is_manual TINYINT(1) NOT NULL DEFAULT 0,
      product_name VARCHAR(180) NOT NULL,
      unit_price DECIMAL(12,2) NOT NULL DEFAULT 0,
      quantity INT UNSIGNED NOT NULL DEFAULT 1,
      line_total DECIMAL(12,2) NOT NULL DEFAULT 0,
      thumbnail_url MEDIUMTEXT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);
  console.log('[core-schema] tabla sales_ticket_items lista');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS cash_payments (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      external_id VARCHAR(64) NULL,
      user_id BIGINT UNSIGNED NULL,
      amount DECIMAL(12,2) NOT NULL DEFAULT 0,
      description VARCHAR(255) NULL,
      status ENUM('confirmed', 'cancelled') NOT NULL DEFAULT 'confirmed',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);
  console.log('[core-schema] tabla cash_payments lista');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS cash_deposits (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      external_id VARCHAR(64) NULL,
      user_id BIGINT UNSIGNED NULL,
      amount DECIMAL(12,2) NOT NULL DEFAULT 0,
      description VARCHAR(255) NULL,
      status ENUM('confirmed', 'cancelled') NOT NULL DEFAULT 'confirmed',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);
  console.log('[core-schema] tabla cash_deposits lista');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS customers (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(120) NOT NULL,
      phone VARCHAR(40) NULL,
      notes VARCHAR(255) NULL,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);
  console.log('[core-schema] tabla customers lista');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS customer_account_payments (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      external_id VARCHAR(64) NULL,
      customer_id BIGINT UNSIGNED NOT NULL,
      user_id BIGINT UNSIGNED NULL,
      payment_method ENUM('efectivo', 'tarjeta') NOT NULL DEFAULT 'efectivo',
      amount DECIMAL(12,2) NOT NULL DEFAULT 0,
      notes VARCHAR(255) NULL,
      status ENUM('confirmed', 'cancelled') NOT NULL DEFAULT 'confirmed',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);
  console.log('[core-schema] tabla customer_account_payments lista');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS customer_loyalty_movements (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      customer_id BIGINT UNSIGNED NOT NULL,
      sale_id BIGINT UNSIGNED NULL,
      direction ENUM('earn', 'redeem') NOT NULL,
      points INT UNSIGNED NOT NULL DEFAULT 0,
      balance_after INT NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);
  console.log('[core-schema] tabla customer_loyalty_movements lista');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS scanner_dashboard_daily (
      business_date DATE NOT NULL,
      initial_cash DECIMAL(12,2) NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (business_date)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);
  console.log('[core-schema] tabla scanner_dashboard_daily lista');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS scanner_dashboard_next_day_preloads (
      target_business_date DATE NOT NULL,
      initial_cash DECIMAL(12,2) NOT NULL DEFAULT 0,
      created_by_user_id BIGINT UNSIGNED NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (target_business_date)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);
  console.log('[core-schema] tabla scanner_dashboard_next_day_preloads lista');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS scanner_monthly_week_overrides (
      month_key CHAR(7) NOT NULL,
      week_number TINYINT UNSIGNED NOT NULL,
      sales_total DECIMAL(12,2) NOT NULL DEFAULT 0,
      payments_total DECIMAL(12,2) NOT NULL DEFAULT 0,
      note VARCHAR(255) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (month_key, week_number)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);
  console.log('[core-schema] tabla scanner_monthly_week_overrides lista');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS scanner_diagnostic_events (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      event_type VARCHAR(80) NOT NULL,
      severity ENUM('info', 'warning', 'error') NOT NULL DEFAULT 'error',
      message VARCHAR(255) NOT NULL,
      user_id BIGINT UNSIGNED NULL,
      username_snapshot VARCHAR(80) NULL,
      role_snapshot VARCHAR(20) NULL,
      source_app VARCHAR(40) NOT NULL DEFAULT 'frontend',
      source_label VARCHAR(120) NULL,
      terminal_id VARCHAR(80) NULL,
      context_json LONGTEXT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);
  console.log('[core-schema] tabla scanner_diagnostic_events lista');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS stock_requests (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      provider_name VARCHAR(180) NOT NULL,
      requested_by_user_id BIGINT UNSIGNED NOT NULL,
      requested_by_label VARCHAR(120) NOT NULL,
      status ENUM('pending', 'resolved') NOT NULL DEFAULT 'pending',
      resolved_by_user_id BIGINT UNSIGNED NULL,
      resolved_at DATETIME NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);
  console.log('[core-schema] tabla stock_requests lista');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS stock_request_items (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      request_id BIGINT UNSIGNED NOT NULL,
      product_name VARCHAR(180) NOT NULL,
      quantity INT UNSIGNED NOT NULL DEFAULT 1,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);
  console.log('[core-schema] tabla stock_request_items lista');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS scanner_cart_transfers (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      items_json JSON NOT NULL,
      total_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
      status ENUM('pending', 'accepted', 'rejected') NOT NULL DEFAULT 'pending',
      created_by_user_id BIGINT UNSIGNED NULL,
      accepted_by_user_id BIGINT UNSIGNED NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      accepted_at DATETIME NULL,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);
  console.log('[core-schema] tabla scanner_cart_transfers lista');
}

// Caja 2 es un login compartido fijo (como "nova" para operario): no hace
// falta que el admin cree el usuario a mano. Password en texto plano acá
// porque es exactamente lo mismo que ya pasa con nova/nova123 en el
// frontend - no es una cuenta sensible, es una caja registradora.
async function ensureCaja2Account(pool) {
  const passwordHash = buildScryptHash('caja2123');
  await pool.query(
    `
      INSERT INTO auth_users (username, password_hash, display_name, role, is_active)
      VALUES ('caja2', ?, 'Caja 2', 'caja2', 1)
      ON DUPLICATE KEY UPDATE
        display_name = VALUES(display_name),
        role = 'caja2',
        is_active = 1
    `,
    [passwordHash]
  );
  console.log('[core-schema] cuenta caja2 asegurada');
}

async function ensureConstraintsAndIndexes(pool) {
  await ensureAuthUsersRoleCaja2Enum(pool);
  await ensureScannerCartTransferApprovalColumns(pool);
  await ensureSalesTicketCustomerColumn(pool);
  await ensureSalesTicketPaymentMethodColumn(pool);
  await ensureSalesTicketShiftColumn(pool);
  await ensureScannerShiftOpeningCashColumn(pool);
  await ensureCustomerAccountPaymentCoveredItemsColumn(pool);
  await ensureSalesTicketItemsThumbnailWide(pool);
  await ensureCustomerLoyaltyPointsBalanceColumn(pool);
  await ensureCustomerAllowsAccountSalesColumn(pool);
  await ensureCustomerCedulaColumn(pool);
  await ensureSalesTicketLoyaltyColumns(pool);

  await ensureForeignKey(
    pool,
    'auth_sessions',
    'fk_auth_sessions_user_id',
    `
      ALTER TABLE auth_sessions
      ADD CONSTRAINT fk_auth_sessions_user_id
      FOREIGN KEY (user_id)
      REFERENCES auth_users(id)
      ON UPDATE CASCADE
      ON DELETE CASCADE
    `
  );

  await ensureForeignKey(
    pool,
    'sales_tickets',
    'fk_sales_tickets_user_id',
    `
      ALTER TABLE sales_tickets
      ADD CONSTRAINT fk_sales_tickets_user_id
      FOREIGN KEY (user_id)
      REFERENCES auth_users(id)
      ON UPDATE CASCADE
      ON DELETE SET NULL
    `
  );

  await ensureForeignKey(
    pool,
    'sales_tickets',
    'fk_sales_tickets_customer_id',
    `
      ALTER TABLE sales_tickets
      ADD CONSTRAINT fk_sales_tickets_customer_id
      FOREIGN KEY (customer_id)
      REFERENCES customers(id)
      ON UPDATE CASCADE
      ON DELETE SET NULL
    `
  );

  await ensureForeignKey(
    pool,
    'sales_tickets',
    'fk_sales_tickets_shift_id',
    `
      ALTER TABLE sales_tickets
      ADD CONSTRAINT fk_sales_tickets_shift_id
      FOREIGN KEY (shift_id)
      REFERENCES scanner_shifts(id)
      ON UPDATE CASCADE
      ON DELETE SET NULL
    `
  );

  await ensureForeignKey(
    pool,
    'sales_ticket_items',
    'fk_sales_ticket_items_sale_id',
    `
      ALTER TABLE sales_ticket_items
      ADD CONSTRAINT fk_sales_ticket_items_sale_id
      FOREIGN KEY (sale_id)
      REFERENCES sales_tickets(id)
      ON UPDATE CASCADE
      ON DELETE CASCADE
    `
  );

  await ensureForeignKey(
    pool,
    'cash_payments',
    'fk_cash_payments_user_id',
    `
      ALTER TABLE cash_payments
      ADD CONSTRAINT fk_cash_payments_user_id
      FOREIGN KEY (user_id)
      REFERENCES auth_users(id)
      ON UPDATE CASCADE
      ON DELETE SET NULL
    `
  );

  await ensureForeignKey(
    pool,
    'cash_deposits',
    'fk_cash_deposits_user_id',
    `
      ALTER TABLE cash_deposits
      ADD CONSTRAINT fk_cash_deposits_user_id
      FOREIGN KEY (user_id)
      REFERENCES auth_users(id)
      ON UPDATE CASCADE
      ON DELETE SET NULL
    `
  );

  await ensureForeignKey(
    pool,
    'customer_account_payments',
    'fk_customer_account_payments_customer_id',
    `
      ALTER TABLE customer_account_payments
      ADD CONSTRAINT fk_customer_account_payments_customer_id
      FOREIGN KEY (customer_id)
      REFERENCES customers(id)
      ON UPDATE CASCADE
      ON DELETE RESTRICT
    `
  );

  await ensureForeignKey(
    pool,
    'customer_account_payments',
    'fk_customer_account_payments_user_id',
    `
      ALTER TABLE customer_account_payments
      ADD CONSTRAINT fk_customer_account_payments_user_id
      FOREIGN KEY (user_id)
      REFERENCES auth_users(id)
      ON UPDATE CASCADE
      ON DELETE SET NULL
    `
  );

  await ensureForeignKey(
    pool,
    'customer_loyalty_movements',
    'fk_customer_loyalty_movements_customer_id',
    `
      ALTER TABLE customer_loyalty_movements
      ADD CONSTRAINT fk_customer_loyalty_movements_customer_id
      FOREIGN KEY (customer_id)
      REFERENCES customers(id)
      ON UPDATE CASCADE
      ON DELETE RESTRICT
    `
  );

  await ensureForeignKey(
    pool,
    'customer_loyalty_movements',
    'fk_customer_loyalty_movements_sale_id',
    `
      ALTER TABLE customer_loyalty_movements
      ADD CONSTRAINT fk_customer_loyalty_movements_sale_id
      FOREIGN KEY (sale_id)
      REFERENCES sales_tickets(id)
      ON UPDATE CASCADE
      ON DELETE SET NULL
    `
  );

  await ensureForeignKey(
    pool,
    'scanner_diagnostic_events',
    'fk_scanner_diagnostic_events_user_id',
    `
      ALTER TABLE scanner_diagnostic_events
      ADD CONSTRAINT fk_scanner_diagnostic_events_user_id
      FOREIGN KEY (user_id)
      REFERENCES auth_users(id)
      ON UPDATE CASCADE
      ON DELETE SET NULL
    `
  );

  await ensureForeignKey(
    pool,
    'scanner_dashboard_next_day_preloads',
    'fk_scanner_dashboard_next_day_preloads_created_by_user_id',
    `
      ALTER TABLE scanner_dashboard_next_day_preloads
      ADD CONSTRAINT fk_scanner_dashboard_next_day_preloads_created_by_user_id
      FOREIGN KEY (created_by_user_id)
      REFERENCES auth_users(id)
      ON UPDATE CASCADE
      ON DELETE SET NULL
    `
  );

  await ensureForeignKey(
    pool,
    'stock_requests',
    'fk_stock_requests_requested_by_user_id',
    `
      ALTER TABLE stock_requests
      ADD CONSTRAINT fk_stock_requests_requested_by_user_id
      FOREIGN KEY (requested_by_user_id)
      REFERENCES auth_users(id)
      ON UPDATE CASCADE
      ON DELETE RESTRICT
    `
  );

  await ensureForeignKey(
    pool,
    'stock_requests',
    'fk_stock_requests_resolved_by_user_id',
    `
      ALTER TABLE stock_requests
      ADD CONSTRAINT fk_stock_requests_resolved_by_user_id
      FOREIGN KEY (resolved_by_user_id)
      REFERENCES auth_users(id)
      ON UPDATE CASCADE
      ON DELETE SET NULL
    `
  );

  await ensureForeignKey(
    pool,
    'stock_request_items',
    'fk_stock_request_items_request_id',
    `
      ALTER TABLE stock_request_items
      ADD CONSTRAINT fk_stock_request_items_request_id
      FOREIGN KEY (request_id)
      REFERENCES stock_requests(id)
      ON UPDATE CASCADE
      ON DELETE CASCADE
    `
  );

  await ensureIndex(pool, 'auth_users', 'ux_auth_users_username', 'ALTER TABLE auth_users ADD UNIQUE INDEX ux_auth_users_username (username)');
  await ensureIndex(pool, 'auth_users', 'idx_auth_users_role_active', 'ALTER TABLE auth_users ADD INDEX idx_auth_users_role_active (role, is_active)');
  await ensureIndex(pool, 'auth_sessions', 'ux_auth_sessions_token_hash', 'ALTER TABLE auth_sessions ADD UNIQUE INDEX ux_auth_sessions_token_hash (token_hash)');
  await ensureIndex(pool, 'auth_sessions', 'idx_auth_sessions_user_active', 'ALTER TABLE auth_sessions ADD INDEX idx_auth_sessions_user_active (user_id, revoked_at, expires_at)');
  await ensureIndex(pool, 'auth_sessions', 'idx_auth_sessions_expires_at', 'ALTER TABLE auth_sessions ADD INDEX idx_auth_sessions_expires_at (expires_at)');

  await ensureIndex(pool, 'sales_tickets', 'ux_sales_tickets_external_id', 'ALTER TABLE sales_tickets ADD UNIQUE INDEX ux_sales_tickets_external_id (external_id)');
  await ensureIndex(pool, 'sales_tickets', 'idx_sales_tickets_created_at', 'ALTER TABLE sales_tickets ADD INDEX idx_sales_tickets_created_at (created_at)');
  await ensureIndex(pool, 'sales_tickets', 'idx_sales_tickets_user_created', 'ALTER TABLE sales_tickets ADD INDEX idx_sales_tickets_user_created (user_id, created_at)');
  await ensureIndex(pool, 'sales_tickets', 'idx_sales_tickets_customer_created', 'ALTER TABLE sales_tickets ADD INDEX idx_sales_tickets_customer_created (customer_id, created_at)');
  await ensureIndex(pool, 'sales_tickets', 'idx_sales_tickets_shift_created', 'ALTER TABLE sales_tickets ADD INDEX idx_sales_tickets_shift_created (shift_id, created_at)');
  await ensureIndex(pool, 'sales_tickets', 'idx_sales_tickets_status_created', 'ALTER TABLE sales_tickets ADD INDEX idx_sales_tickets_status_created (status, created_at)');
  await ensureIndex(pool, 'sales_tickets', 'idx_sales_tickets_payment_method_created', 'ALTER TABLE sales_tickets ADD INDEX idx_sales_tickets_payment_method_created (sale_payment_method, created_at)');
  await ensureIndex(pool, 'customers', 'idx_customers_name_active', 'ALTER TABLE customers ADD INDEX idx_customers_name_active (name, is_active)');
  await ensureIndex(pool, 'customers', 'ux_customers_cedula', 'ALTER TABLE customers ADD UNIQUE INDEX ux_customers_cedula (cedula)');
  await ensureIndex(pool, 'scanner_shifts', 'idx_scanner_shifts_business_date_status', 'ALTER TABLE scanner_shifts ADD INDEX idx_scanner_shifts_business_date_status (business_date, status, shift_type)');
  await ensureIndex(pool, 'scanner_shifts', 'idx_scanner_shifts_opened_at', 'ALTER TABLE scanner_shifts ADD INDEX idx_scanner_shifts_opened_at (opened_at)');

  await ensureIndex(pool, 'sales_ticket_items', 'idx_sales_ticket_items_sale_id', 'ALTER TABLE sales_ticket_items ADD INDEX idx_sales_ticket_items_sale_id (sale_id)');
  await ensureIndex(pool, 'sales_ticket_items', 'idx_sales_ticket_items_product_id', 'ALTER TABLE sales_ticket_items ADD INDEX idx_sales_ticket_items_product_id (product_id)');
  await ensureIndex(pool, 'sales_ticket_items', 'idx_sales_ticket_items_product_name', 'ALTER TABLE sales_ticket_items ADD INDEX idx_sales_ticket_items_product_name (product_name)');

  await ensureIndex(pool, 'cash_payments', 'ux_cash_payments_external_id', 'ALTER TABLE cash_payments ADD UNIQUE INDEX ux_cash_payments_external_id (external_id)');
  await ensureIndex(pool, 'cash_payments', 'idx_cash_payments_created_at', 'ALTER TABLE cash_payments ADD INDEX idx_cash_payments_created_at (created_at)');
  await ensureIndex(pool, 'cash_payments', 'idx_cash_payments_user_created', 'ALTER TABLE cash_payments ADD INDEX idx_cash_payments_user_created (user_id, created_at)');
  await ensureIndex(pool, 'cash_payments', 'idx_cash_payments_status_created', 'ALTER TABLE cash_payments ADD INDEX idx_cash_payments_status_created (status, created_at)');
  await ensureIndex(pool, 'cash_deposits', 'ux_cash_deposits_external_id', 'ALTER TABLE cash_deposits ADD UNIQUE INDEX ux_cash_deposits_external_id (external_id)');
  await ensureIndex(pool, 'cash_deposits', 'idx_cash_deposits_created_at', 'ALTER TABLE cash_deposits ADD INDEX idx_cash_deposits_created_at (created_at)');
  await ensureIndex(pool, 'cash_deposits', 'idx_cash_deposits_user_created', 'ALTER TABLE cash_deposits ADD INDEX idx_cash_deposits_user_created (user_id, created_at)');
  await ensureIndex(pool, 'cash_deposits', 'idx_cash_deposits_status_created', 'ALTER TABLE cash_deposits ADD INDEX idx_cash_deposits_status_created (status, created_at)');
  await ensureIndex(pool, 'customer_account_payments', 'ux_customer_account_payments_external_id', 'ALTER TABLE customer_account_payments ADD UNIQUE INDEX ux_customer_account_payments_external_id (external_id)');
  await ensureIndex(pool, 'customer_account_payments', 'idx_customer_account_payments_customer_status_created', 'ALTER TABLE customer_account_payments ADD INDEX idx_customer_account_payments_customer_status_created (customer_id, status, created_at)');
  await ensureIndex(pool, 'customer_account_payments', 'idx_customer_account_payments_method_created', 'ALTER TABLE customer_account_payments ADD INDEX idx_customer_account_payments_method_created (payment_method, created_at)');
  await ensureIndex(pool, 'customer_account_payments', 'idx_customer_account_payments_user_created', 'ALTER TABLE customer_account_payments ADD INDEX idx_customer_account_payments_user_created (user_id, created_at)');
  await ensureIndex(pool, 'customer_loyalty_movements', 'idx_customer_loyalty_movements_customer_created', 'ALTER TABLE customer_loyalty_movements ADD INDEX idx_customer_loyalty_movements_customer_created (customer_id, created_at)');
  await ensureIndex(pool, 'customer_loyalty_movements', 'idx_customer_loyalty_movements_sale_id', 'ALTER TABLE customer_loyalty_movements ADD INDEX idx_customer_loyalty_movements_sale_id (sale_id)');
  await ensureIndex(pool, 'sales_tickets', 'idx_sales_tickets_points_used', 'ALTER TABLE sales_tickets ADD INDEX idx_sales_tickets_points_used (points_used)');
  await ensureIndex(pool, 'scanner_dashboard_daily', 'idx_scanner_dashboard_daily_updated_at', 'ALTER TABLE scanner_dashboard_daily ADD INDEX idx_scanner_dashboard_daily_updated_at (updated_at)');
  await ensureIndex(pool, 'scanner_dashboard_next_day_preloads', 'idx_scanner_dashboard_next_day_preloads_updated_at', 'ALTER TABLE scanner_dashboard_next_day_preloads ADD INDEX idx_scanner_dashboard_next_day_preloads_updated_at (updated_at)');
  await ensureIndex(pool, 'scanner_monthly_week_overrides', 'idx_scanner_monthly_week_overrides_updated_at', 'ALTER TABLE scanner_monthly_week_overrides ADD INDEX idx_scanner_monthly_week_overrides_updated_at (updated_at)');
  await ensureIndex(pool, 'scanner_diagnostic_events', 'idx_scanner_diagnostic_events_created_at', 'ALTER TABLE scanner_diagnostic_events ADD INDEX idx_scanner_diagnostic_events_created_at (created_at)');
  await ensureIndex(pool, 'scanner_diagnostic_events', 'idx_scanner_diagnostic_events_event_type', 'ALTER TABLE scanner_diagnostic_events ADD INDEX idx_scanner_diagnostic_events_event_type (event_type, created_at)');
  await ensureIndex(pool, 'scanner_diagnostic_events', 'idx_scanner_diagnostic_events_user_created', 'ALTER TABLE scanner_diagnostic_events ADD INDEX idx_scanner_diagnostic_events_user_created (user_id, created_at)');
  await ensureIndex(pool, 'stock_requests', 'idx_stock_requests_status_created', 'ALTER TABLE stock_requests ADD INDEX idx_stock_requests_status_created (status, created_at)');
  await ensureIndex(pool, 'stock_requests', 'idx_stock_requests_requested_by_status', 'ALTER TABLE stock_requests ADD INDEX idx_stock_requests_requested_by_status (requested_by_user_id, status, created_at)');
  await ensureIndex(pool, 'stock_request_items', 'idx_stock_request_items_request_id', 'ALTER TABLE stock_request_items ADD INDEX idx_stock_request_items_request_id (request_id)');
}

async function ensureBootstrapAdmin(pool) {
  const username = String(env.auth.bootstrapAdminUser || '').trim();
  const passwordHash = String(env.auth.bootstrapAdminPasswordHash || '').trim();
  const displayName = String(env.auth.bootstrapAdminDisplayName || '').trim();

  if (!username || !passwordHash) {
    console.log('[core-schema] bootstrap admin omitido (AUTH_BOOTSTRAP_ADMIN_USER/AUTH_BOOTSTRAP_ADMIN_PASSWORD_HASH vacios)');
    return;
  }

  await pool.query(
    `
      INSERT INTO auth_users (username, password_hash, display_name, role, is_active)
      VALUES (?, ?, ?, 'admin', 1)
      ON DUPLICATE KEY UPDATE
        password_hash = VALUES(password_hash),
        display_name = VALUES(display_name),
        role = 'admin',
        is_active = 1
    `,
    [username, passwordHash, displayName || username]
  );

  console.log('[core-schema] bootstrap admin asegurado');
}

export async function ensureCoreSchema({ closePool = true } = {}) {
  const pool = getPool();
  if (!pool) {
    console.log('[core-schema] DB no configurada, se omite');
    return;
  }

  await ensureTables(pool);
  await ensureConstraintsAndIndexes(pool);
  await ensureBootstrapAdmin(pool);
  await ensureCaja2Account(pool);
  if (closePool) {
    await pool.end();
  }
  console.log('[core-schema] listo');
}

async function main() {
  await ensureCoreSchema({ closePool: true });
}

const isDirectExecution = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];

if (isDirectExecution) {
  main().catch((error) => {
    console.error(`[core-schema] error: ${error?.message || error}`);
    process.exit(1);
  });
}
