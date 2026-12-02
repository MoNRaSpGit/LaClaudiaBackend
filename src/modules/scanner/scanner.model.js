export function normalizeBarcode(rawBarcode) {
  return String(rawBarcode || '').trim();
}

const STORE_TIME_ZONE = 'America/Montevideo';
export const INITIAL_CASH_PRELOAD_OPEN_HOUR = 22;
export const SHIFT_TYPES = ['manana', 'tarde', 'noche'];

const SHIFT_TYPE_LABELS = {
  manana: 'Mañana',
  tarde: 'Tarde',
  noche: 'Noche'
};

export function normalizeLimit(rawLimit) {
  const parsed = Number(rawLimit);
  if (!Number.isFinite(parsed)) {
    return 5;
  }
  return Math.max(1, Math.min(50, Math.floor(parsed)));
}

export function normalizeProductSearchQuery(rawQuery) {
  return String(rawQuery || '').trim().slice(0, 80);
}

export function escapeId(identifier) {
  return `\`${String(identifier).replace(/`/g, '``')}\``;
}

export function roundMoney2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

/**
 * Camina el historial de ventas a cuenta (mas viejas primero) contra el total
 * ya pagado historicamente, y devuelve cuales quedan impagas (FIFO: las mas
 * viejas se consideran saldadas primero por los pagos ya registrados). Es el
 * unico lugar donde se decide "que ventas siguen debiendose" - lo usan tanto
 * el registro de un pago nuevo como la pantalla de detalle del cliente, para
 * que ticket y pantalla nunca puedan mostrar cosas distintas.
 */
function getOutstandingSalesFifo({ salesAsc = [], totalPaymentsBefore = 0 }) {
  let alreadyPaid = Number(totalPaymentsBefore || 0);
  const outstandingSales = [];
  salesAsc.forEach((sale) => {
    const saleAmount = Number(sale.total_amount ?? sale.totalAmount ?? 0);
    if (alreadyPaid >= saleAmount - 0.005) {
      alreadyPaid = roundMoney2(alreadyPaid - saleAmount);
      return;
    }
    outstandingSales.push(sale);
    alreadyPaid = 0;
  });
  return outstandingSales;
}

/**
 * Suma ventas (mas viejas primero) sin pasarse nunca de un tope. Si en algun
 * punto del historial un pago no cubrio una venta completa, esa venta queda
 * "trabada" como impaga entera aunque en la practica ya se haya cubierto
 * parte de ella - no hay forma de partir una venta en el modelo actual. Para
 * no arriesgar mostrar en un ticket mas plata de la que realmente se debe
 * (mas vale mostrar de menos que de mas con guita de por medio), esta
 * funcion corta ANTES de esa venta si ya no entra completa en el monto
 * disponible, en vez de agregarla igual y pasarse.
 */
export function selectSalesUpToAmount({ salesAsc = [], targetAmount = 0 }) {
  let remaining = roundMoney2(targetAmount);
  const selected = [];
  for (const sale of salesAsc) {
    const saleAmount = Number(sale.total_amount ?? sale.totalAmount ?? 0);
    if (saleAmount > remaining + 0.005) {
      break;
    }
    selected.push(sale);
    remaining = roundMoney2(remaining - saleAmount);
  }
  return selected;
}

/**
 * Dado el historial de ventas a cuenta de un cliente (mas viejas primero) y
 * lo que ya se pago historicamente, calcula la deuda real y valida un pago
 * nuevo contra esa deuda. Pura (sin DB) para poder testearla sin mysql y para
 * que backend y el calculo de "que cubre este pago" usen la misma fuente de
 * verdad en vez de que el frontend adivine con datos que pueden estar viejos.
 */
export function reconcileCustomerAccountPayment({ salesAsc = [], totalPaymentsBefore = 0, paymentAmount = 0 }) {
  const totalSales = salesAsc.reduce((sum, sale) => sum + Number(sale.total_amount ?? sale.totalAmount ?? 0), 0);
  const debtTotal = roundMoney2(Math.max(totalSales - Number(totalPaymentsBefore || 0), 0));
  const normalizedPaymentAmount = roundMoney2(paymentAmount);

  if (normalizedPaymentAmount - debtTotal > 0.01) {
    const error = new Error('El pago supera la deuda actual del cliente.');
    error.statusCode = 409;
    throw error;
  }

  const outstandingSales = getOutstandingSalesFifo({ salesAsc, totalPaymentsBefore });
  const isFullyClosing = roundMoney2(debtTotal - normalizedPaymentAmount) <= 0.01;

  // Si el pago cierra toda la cuenta, cubre TODAS las ventas impagas (es
  // literalmente lo que significa cerrar la cuenta) aunque, por un desajuste
  // viejo en el historial, la suma de esas ventas no calce centavo a centavo
  // con el monto cobrado - la plata cobrada (paymentAmount/debtTotal) sigue
  // siendo la correcta de cualquier manera.
  // Si en cambio es un pago parcial (hoy no deberia pasar desde la UI, pero
  // la API lo permite), cubre las mas viejas primero sin pasarse nunca del
  // monto pagado, para no marcar como "cubierta" una venta que en realidad
  // no se termino de pagar.
  const coveredSales = isFullyClosing
    ? outstandingSales
    : selectSalesUpToAmount({ salesAsc: outstandingSales, targetAmount: normalizedPaymentAmount });

  return {
    debtTotal,
    paymentAmount: normalizedPaymentAmount,
    isFullyClosing,
    coveredSaleIds: coveredSales.map((sale) => Number(sale.id)),
    debtRemaining: roundMoney2(Math.max(debtTotal - normalizedPaymentAmount, 0))
  };
}

/**
 * Marca, para cada venta a cuenta del historial (mas viejas primero), si ya
 * quedo saldada por los pagos registrados o si todavia esta pendiente. Usa
 * la misma reconciliacion FIFO que registerCustomerAccountPayment para que
 * la pantalla de detalle del cliente y el comprobante impreso coincidan
 * siempre con la deuda real.
 */
export function annotateAccountSalesSettlement({ salesAsc = [], totalPayments = 0 }) {
  const outstandingSales = getOutstandingSalesFifo({ salesAsc, totalPaymentsBefore: totalPayments });
  const outstandingIds = new Set(outstandingSales.map((sale) => Number(sale.id)));
  return salesAsc.map((sale) => ({
    ...sale,
    isSettled: !outstandingIds.has(Number(sale.id))
  }));
}

export function buildCoveredItemsSnapshot(coveredItemRows = []) {
  const itemsByName = new Map();
  coveredItemRows.forEach((item) => {
    const name = String(item.product_name ?? item.name ?? '').trim();
    if (!name) {
      return;
    }
    const current = itemsByName.get(name) || { name, quantity: 0, lineTotal: 0 };
    current.quantity += Number(item.quantity || 0);
    current.lineTotal = roundMoney2(current.lineTotal + Number(item.line_total ?? item.lineTotal ?? 0));
    itemsByName.set(name, current);
  });
  return Array.from(itemsByName.values());
}

function normalizeOptionalString(value) {
  const normalized = String(value || '').trim();
  return normalized || null;
}

function normalizeOptionalInteger(value) {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return null;
  }
  return parsed;
}

function normalizeMoney(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }
  return Number(parsed.toFixed(2));
}

function normalizeRequiredInteger(value) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return null;
  }
  return parsed;
}

function normalizeOptionalImageSource(value) {
  if (value === undefined) {
    return undefined;
  }

  if (value === null) {
    return null;
  }

  const normalized = String(value || '').trim();
  if (!normalized) {
    return null;
  }

  if (normalized.startsWith('data:image') || normalized.startsWith('http://') || normalized.startsWith('https://')) {
    return normalized;
  }

  const error = new Error('thumbnail_url invalida');
  error.statusCode = 400;
  throw error;
}

function normalizeQuantity(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }
  return Math.max(1, Math.floor(parsed));
}

function normalizeSalePaymentMethod(value) {
  const normalized = String(value || '').trim().toLowerCase();
  if (normalized === 'efectivo' || normalized === 'tarjeta' || normalized === 'cuenta') {
    return normalized;
  }

  if (normalized === 'debito' || normalized === 'credito') {
    return 'tarjeta';
  }

  return 'efectivo';
}

function normalizeCustomerAccountPaymentMethod(value) {
  const normalized = String(value || '').trim().toLowerCase();
  if (normalized === 'efectivo' || normalized === 'tarjeta') {
    return normalized;
  }

  if (normalized === 'debito' || normalized === 'credito') {
    return 'tarjeta';
  }

  return 'efectivo';
}

function parseDateOnly(rawValue) {
  const value = String(rawValue || '').trim();
  if (!value) {
    return null;
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));

  if (
    date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1
    || date.getUTCDate() !== day
  ) {
    return null;
  }

  return date;
}

function getDatePartsInTimeZone(date, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  });

  const parts = formatter.formatToParts(date);
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour),
    minute: Number(map.minute),
    second: Number(map.second)
  };
}

function getTimeZoneOffsetMs(date, timeZone) {
  const parts = getDatePartsInTimeZone(date, timeZone);
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return asUtc - date.getTime();
}

function getUtcDateForStoreDateTime(year, month, day, hour = 0, minute = 0, second = 0) {
  const utcGuess = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  const offsetMs = getTimeZoneOffsetMs(utcGuess, STORE_TIME_ZONE);
  const shifted = new Date(utcGuess.getTime() - offsetMs);
  const shiftedOffsetMs = getTimeZoneOffsetMs(shifted, STORE_TIME_ZONE);

  if (shiftedOffsetMs === offsetMs) {
    return shifted;
  }

  return new Date(utcGuess.getTime() - shiftedOffsetMs);
}

function toDateLabelFromParts(year, month, day) {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseDateLabel(rawValue) {
  const date = parseDateOnly(rawValue);
  if (!date) {
    return null;
  }

  return toDateLabelFromParts(
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    date.getUTCDate()
  );
}

// Misma logica de corte a las 02:00: a esta instancia le restamos
// BUSINESS_DAY_CUTOFF_HOUR horas antes de mirar que fecha de calendario es,
// asi una venta/consulta a la 1 de la madrugada todavia cae en el dia
// comercial de ayer (coincide con el rango que devuelve getStoreDayRangeUtc).
function toBusinessDayInstant(date) {
  return new Date(date.getTime() - BUSINESS_DAY_CUTOFF_HOUR * 60 * 60 * 1000);
}

function getStoreTodayDateLabel() {
  const parts = getDatePartsInTimeZone(toBusinessDayInstant(new Date()), STORE_TIME_ZONE);
  return toDateLabelFromParts(parts.year, parts.month, parts.day);
}

export function getCurrentStoreDateLabel() {
  return getStoreTodayDateLabel();
}

export function getStoreDateLabelForDate(date = new Date()) {
  const parts = getDatePartsInTimeZone(toBusinessDayInstant(date), STORE_TIME_ZONE);
  return toDateLabelFromParts(parts.year, parts.month, parts.day);
}

function shiftDateLabel(dateLabel, days) {
  const parsed = parseDateOnly(dateLabel);
  if (!parsed) {
    return null;
  }

  parsed.setUTCDate(parsed.getUTCDate() + days);
  return toDateLabelFromParts(
    parsed.getUTCFullYear(),
    parsed.getUTCMonth() + 1,
    parsed.getUTCDate()
  );
}

// El local sigue operando despues de la medianoche: un turno abierto a la
// noche (o una venta hecha a la 1 de la madrugada) tiene que seguir contando
// como el dia comercial anterior, no como uno nuevo. Por eso el "dia" para
// turno/dashboard no corta a las 00:00 sino a las 02:00 - antes de esa hora
// seguis en el dia de ayer.
const BUSINESS_DAY_CUTOFF_HOUR = 2;

function getStoreDayRangeUtc(dateLabel) {
  const normalizedDateLabel = parseDateLabel(dateLabel);
  if (!normalizedDateLabel) {
    return null;
  }

  const [year, month, day] = normalizedDateLabel.split('-').map((value) => Number(value));
  const nextDateLabel = shiftDateLabel(normalizedDateLabel, 1);
  const [nextYear, nextMonth, nextDay] = nextDateLabel.split('-').map((value) => Number(value));

  return {
    dayStart: getUtcDateForStoreDateTime(year, month, day, BUSINESS_DAY_CUTOFF_HOUR, 0, 0),
    dayEnd: getUtcDateForStoreDateTime(nextYear, nextMonth, nextDay, BUSINESS_DAY_CUTOFF_HOUR, 0, 0),
    dateLabel: normalizedDateLabel
  };
}

function toMySqlDateTimeUtc(date) {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

function normalizeFloatRange(rawValue, fallback, min, max) {
  const parsed = Number(rawValue);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, parsed));
}

function normalizeIntegerRange(rawValue, fallback, min, max) {
  const parsed = Number(rawValue);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

export function normalizeSalePayload(rawPayload) {
  const payload = rawPayload || {};
  const rawItems = Array.isArray(payload.items) ? payload.items : [];

  if (!rawItems.length) {
    const error = new Error('La venta debe incluir al menos un item');
    error.statusCode = 400;
    throw error;
  }

  const items = rawItems.map((item, index) => {
    const productName = String(item?.nombre || '').trim();
    if (!productName) {
      const error = new Error(`Item #${index + 1}: nombre requerido`);
      error.statusCode = 400;
      throw error;
    }

    const unitPrice = normalizeMoney(item?.precio_venta);
    if (unitPrice === null) {
      const error = new Error(`Item #${index + 1}: precio_venta invalido`);
      error.statusCode = 400;
      throw error;
    }

    const quantity = normalizeQuantity(item?.quantity);
    if (quantity === null) {
      const error = new Error(`Item #${index + 1}: quantity invalida`);
      error.statusCode = 400;
      throw error;
    }

    const isManual = Boolean(item?.isManual);
    const productId = isManual ? null : normalizeOptionalInteger(item?.productId);

    return {
      product_id: productId,
      is_manual: isManual ? 1 : 0,
      product_name: productName,
      unit_price: unitPrice,
      quantity,
      line_total: Number((unitPrice * quantity).toFixed(2)),
      thumbnail_url: normalizeOptionalString(item?.thumbnail_url)
    };
  });

  const totalAmount = Number(items.reduce((acc, item) => acc + item.line_total, 0).toFixed(2));
  const salePaymentMethod = normalizeSalePaymentMethod(payload.paymentMethod);
  // El cliente ahora se puede identificar en cualquier medio de pago (para
  // puntos de fidelidad), no solo en cuenta corriente - en cuenta sigue
  // siendo obligatorio porque ahi tambien define quien queda debiendo.
  const customerId = normalizeOptionalInteger(payload.customerId);

  if (salePaymentMethod === 'cuenta' && customerId === null) {
    const error = new Error('customerId requerido para ventas en cuenta');
    error.statusCode = 400;
    throw error;
  }

  const pointsToUse = normalizeIntegerRange(payload.pointsToUse, 0, 0, Number.MAX_SAFE_INTEGER);

  if (pointsToUse > 0 && customerId === null) {
    const error = new Error('customerId requerido para pagar con puntos');
    error.statusCode = 400;
    throw error;
  }

  if (pointsToUse > totalAmount) {
    const error = new Error('No se pueden usar mas puntos que el total de la venta');
    error.statusCode = 400;
    throw error;
  }

  // Los puntos nuevos se calculan sobre lo que realmente se paga en plata
  // (total menos lo cubierto con puntos viejos), no sobre el total bruto -
  // asi no se "autogeneran" puntos sobre el tramo que ya se pago con puntos.
  // 100 pesos pagados = 1 punto, redondeo normal (0.5 para arriba).
  const netAmountPaid = Number((totalAmount - pointsToUse).toFixed(2));
  const pointsEarned = customerId !== null ? Math.round(netAmountPaid / 100) : 0;

  return {
    external_id: normalizeOptionalString(payload.externalId || payload.id),
    user_id: normalizeOptionalInteger(payload.userId),
    sale_payment_method: salePaymentMethod,
    customer_id: customerId,
    notes: normalizeOptionalString(payload.notes),
    items_count: items.reduce((acc, item) => acc + item.quantity, 0),
    total_amount: totalAmount,
    points_used: pointsToUse,
    points_earned: pointsEarned,
    items
  };
}

// Carrito que Caja 2 manda a Caja 1 (ver scanner_cart_transfers). Es mas
// simple que una venta: no tiene medio de pago ni cliente - eso lo define
// Caja 1 recien cuando cobra, despues de sumar estos items a su carrito.
export function normalizeCartTransferPayload(rawPayload) {
  const payload = rawPayload || {};
  const rawItems = Array.isArray(payload.items) ? payload.items : [];

  if (!rawItems.length) {
    const error = new Error('El carrito a enviar debe incluir al menos un item');
    error.statusCode = 400;
    throw error;
  }

  const items = rawItems.map((item, index) => {
    const productName = String(item?.nombre || '').trim();
    if (!productName) {
      const error = new Error(`Item #${index + 1}: nombre requerido`);
      error.statusCode = 400;
      throw error;
    }

    const unitPrice = normalizeMoney(item?.precio_venta);
    if (unitPrice === null) {
      const error = new Error(`Item #${index + 1}: precio_venta invalido`);
      error.statusCode = 400;
      throw error;
    }

    const quantity = normalizeQuantity(item?.quantity);
    if (quantity === null) {
      const error = new Error(`Item #${index + 1}: quantity invalida`);
      error.statusCode = 400;
      throw error;
    }

    const isManual = Boolean(item?.isManual);
    const productId = isManual ? null : normalizeOptionalInteger(item?.productId);
    // El id del lado de Caja 2 se preserva tal cual (no es un id de DB, es la
    // key de carrito del otro lado) para que Caja 1 pueda sumar cantidades si
    // el mismo producto real ya esta en su carrito.
    const id = String(item?.id || '').trim() || `transfer-item-${index}`;

    return {
      id,
      productId,
      isManual,
      nombre: productName,
      precio_venta: unitPrice,
      quantity,
      lineTotal: Number((unitPrice * quantity).toFixed(2))
    };
  });

  const totalAmount = Number(items.reduce((acc, item) => acc + item.lineTotal, 0).toFixed(2));

  return {
    items,
    total_amount: totalAmount
  };
}

export function getNextStoreDateLabel(date = new Date()) {
  return shiftDateLabel(getStoreDateLabelForDate(date), 1);
}

export function isInitialCashPreloadWindowOpen(date = new Date()) {
  const parts = getDatePartsInTimeZone(date, STORE_TIME_ZONE);
  return Number(parts.hour || 0) >= INITIAL_CASH_PRELOAD_OPEN_HOUR;
}

export function getStoreDateParts(date = new Date()) {
  return getDatePartsInTimeZone(date, STORE_TIME_ZONE);
}

export function normalizeShiftType(rawValue) {
  const normalized = String(rawValue || '').trim().toLowerCase();
  if (SHIFT_TYPES.includes(normalized)) {
    return normalized;
  }
  return null;
}

export function getShiftTypeLabel(rawValue) {
  const normalized = normalizeShiftType(rawValue);
  if (!normalized) {
    return 'Turno';
  }
  return SHIFT_TYPE_LABELS[normalized] || 'Turno';
}

export function normalizeCustomerCreatePayload(rawPayload) {
  const payload = rawPayload || {};
  const name = String(payload.name || payload.nombre || '').trim().slice(0, 120);
  const phone = String(payload.phone || payload.telefono || '').trim().slice(0, 40);
  const cedula = String(payload.cedula || '').trim().slice(0, 20);
  const notes = String(payload.notes || payload.notas || '').trim().slice(0, 255);

  if (!name) {
    const error = new Error('name requerido');
    error.statusCode = 400;
    throw error;
  }

  if (!cedula) {
    const error = new Error('cedula requerida');
    error.statusCode = 400;
    throw error;
  }

  return {
    name,
    phone: phone || null,
    cedula,
    notes: notes || null,
    allows_account_sales: Boolean(payload.allowsAccountSales)
  };
}

export function normalizeCustomerNamePayload(rawPayload) {
  const payload = rawPayload || {};
  const name = String(payload.name || '').trim();

  if (!name) {
    const error = new Error('Ingresa un nombre valido');
    error.statusCode = 400;
    throw error;
  }

  if (name.length > 120) {
    const error = new Error('El nombre no puede superar 120 caracteres');
    error.statusCode = 400;
    throw error;
  }

  return { name };
}

export function normalizeAllowsAccountSalesPayload(rawPayload) {
  const payload = rawPayload || {};
  if (typeof payload.allowsAccountSales !== 'boolean') {
    const error = new Error('allowsAccountSales requerido (boolean)');
    error.statusCode = 400;
    throw error;
  }

  return { allows_account_sales: payload.allowsAccountSales };
}

export function normalizeCustomerId(rawCustomerId) {
  const customerId = normalizeRequiredInteger(rawCustomerId);
  if (customerId === null) {
    const error = new Error('customerId invalido');
    error.statusCode = 400;
    throw error;
  }

  return customerId;
}

export function normalizeCustomerAccountPaymentPayload(rawPayload) {
  const payload = rawPayload || {};
  const customerId = normalizeRequiredInteger(payload.customerId);
  const userId = normalizeOptionalInteger(payload.userId);
  const amount = normalizeMoney(payload.amount);
  const paymentMethod = normalizeCustomerAccountPaymentMethod(payload.paymentMethod);
  const notes = String(payload.notes || payload.note || payload.description || '').trim().slice(0, 255);

  if (customerId === null) {
    const error = new Error('customerId invalido');
    error.statusCode = 400;
    throw error;
  }

  if (amount === null) {
    const error = new Error('Monto de pago invalido');
    error.statusCode = 400;
    throw error;
  }

  return {
    external_id: normalizeOptionalString(payload.externalId || payload.id),
    customer_id: customerId,
    user_id: userId,
    payment_method: paymentMethod,
    amount,
    notes: notes || null
  };
}

export function normalizePaymentPayload(rawPayload) {
  const payload = rawPayload || {};
  const amount = normalizeMoney(payload.amount);

  if (amount === null) {
    const error = new Error('Monto de pago invalido');
    error.statusCode = 400;
    throw error;
  }

  return {
    external_id: normalizeOptionalString(payload.externalId || payload.id),
    user_id: normalizeOptionalInteger(payload.userId),
    amount,
    description: normalizeOptionalString(payload.description)
  };
}

export function normalizeCashDepositPayload(rawPayload) {
  const payload = rawPayload || {};
  const amount = normalizeMoney(payload.amount);
  const description = normalizeOptionalString(payload.description);

  if (amount === null) {
    const error = new Error('Monto de ingreso invalido');
    error.statusCode = 400;
    throw error;
  }

  if (!description) {
    const error = new Error('El motivo del ingreso es obligatorio');
    error.statusCode = 400;
    throw error;
  }

  return {
    external_id: normalizeOptionalString(payload.externalId || payload.id),
    user_id: normalizeOptionalInteger(payload.userId),
    amount,
    description
  };
}

export function normalizeDashboardParams(rawQuery) {
  const query = rawQuery || {};
  const activeDateLabel = parseDateLabel(query.date) || getStoreTodayDateLabel();
  const activeRange = getStoreDayRangeUtc(activeDateLabel);
  const yesterdayRange = getStoreDayRangeUtc(shiftDateLabel(activeDateLabel, -1));
  const hasInitialCashOverride = query.initialCash != null && query.initialCash !== '';

  return {
    dayStart: toMySqlDateTimeUtc(activeRange.dayStart),
    dayEnd: toMySqlDateTimeUtc(activeRange.dayEnd),
    yesterdayStart: toMySqlDateTimeUtc(yesterdayRange.dayStart),
    yesterdayEnd: toMySqlDateTimeUtc(yesterdayRange.dayEnd),
    dateLabel: activeRange.dateLabel,
    initialCash: normalizeFloatRange(query.initialCash, 0, 0, 1000000000),
    hasInitialCashOverride,
    profitRate: normalizeFloatRange(query.profitRate, 0.4, 0, 1),
    movementLimit: normalizeIntegerRange(query.movementLimit, 100, 1, 500),
    rankingLimit: normalizeIntegerRange(query.rankingLimit, 20, 1, 100)
  };
}

export function normalizeDashboardInitialCashPayload(rawPayload, rawQuery) {
  const payload = rawPayload || {};
  const query = rawQuery || {};
  const dateLabel = parseDateLabel(payload.date || query.date) || getStoreTodayDateLabel();
  const parsedInitialCash = Number(payload.initialCash);
  const initialCash = Number.isFinite(parsedInitialCash) && parsedInitialCash >= 0 && parsedInitialCash <= 1000000000
    ? Number(parsedInitialCash.toFixed(2))
    : null;

  if (initialCash === null) {
    const error = new Error('initialCash invalido');
    error.statusCode = 400;
    throw error;
  }

  return {
    dateLabel,
    initialCash
  };
}

export function normalizeScannerShiftOpenPayload(rawPayload) {
  const payload = rawPayload || {};
  const shiftType = normalizeShiftType(payload.shiftType);
  const dateLabel = parseDateLabel(payload.date) || getStoreTodayDateLabel();
  const parsedOpeningCash = Number(payload.openingCash);
  const openingCash = Number.isFinite(parsedOpeningCash) && parsedOpeningCash >= 0 && parsedOpeningCash <= 1000000000
    ? Number(parsedOpeningCash.toFixed(2))
    : 0;

  if (!shiftType) {
    const error = new Error('shiftType invalido');
    error.statusCode = 400;
    throw error;
  }

  return {
    shiftType,
    dateLabel,
    openingCash
  };
}

export function normalizeMonthlySummaryParams(rawQuery) {
  const query = rawQuery || {};
  const limitMonths = normalizeIntegerRange(query.limitMonths, 24, 1, 60);
  const currentDateLabel = getStoreTodayDateLabel();
  const [currentYear, currentMonth] = currentDateLabel.split('-').map((value) => Number(value));
  const monthStartUtc = getUtcDateForStoreDateTime(currentYear, currentMonth, 1, 0, 0, 0);
  const rangeStartUtc = new Date(monthStartUtc);
  rangeStartUtc.setUTCMonth(rangeStartUtc.getUTCMonth() - (limitMonths - 1));
  const nextMonthUtc = new Date(monthStartUtc);
  nextMonthUtc.setUTCMonth(nextMonthUtc.getUTCMonth() + 1);

  return {
    limitMonths,
    rangeStart: toMySqlDateTimeUtc(rangeStartUtc),
    rangeEnd: toMySqlDateTimeUtc(nextMonthUtc),
    currentMonthKey: `${String(currentYear).padStart(4, '0')}-${String(currentMonth).padStart(2, '0')}`
  };
}

export function normalizeMonthlyWeekOverridePayload(rawPayload) {
  const payload = rawPayload || {};
  const monthKey = String(payload.monthKey || '').trim();
  const weekNumber = Number(payload.weekNumber);
  const salesTotal = Number(payload.salesTotal);
  const paymentsTotal = Number(payload.paymentsTotal);
  const note = String(payload.note || '').trim().slice(0, 255);

  if (!/^\d{4}-\d{2}$/.test(monthKey)) {
    const error = new Error('monthKey invalido');
    error.statusCode = 400;
    throw error;
  }

  if (!Number.isInteger(weekNumber) || weekNumber < 1 || weekNumber > 5) {
    const error = new Error('weekNumber invalido');
    error.statusCode = 400;
    throw error;
  }

  if (!Number.isFinite(salesTotal) || salesTotal < 0 || salesTotal > 1000000000) {
    const error = new Error('salesTotal invalido');
    error.statusCode = 400;
    throw error;
  }

  if (!Number.isFinite(paymentsTotal) || paymentsTotal < 0 || paymentsTotal > 1000000000) {
    const error = new Error('paymentsTotal invalido');
    error.statusCode = 400;
    throw error;
  }

  return {
    monthKey,
    weekNumber,
    salesTotal: Number(salesTotal.toFixed(2)),
    paymentsTotal: Number(paymentsTotal.toFixed(2)),
    note: note || null
  };
}

export function normalizeProductUpdatePayload(rawProductId, rawPayload) {
  const productId = normalizeRequiredInteger(rawProductId);
  if (productId === null) {
    const error = new Error('productId invalido');
    error.statusCode = 400;
    throw error;
  }

  const payload = rawPayload || {};
  const nombre = String(payload.nombre || '').trim();
  const precioVenta = normalizeMoney(payload.precio_venta);
  const thumbnailUrl = normalizeOptionalImageSource(payload.thumbnail_url);

  if (!nombre) {
    const error = new Error('nombre requerido');
    error.statusCode = 400;
    throw error;
  }

  if (precioVenta === null) {
    const error = new Error('precio_venta invalido');
    error.statusCode = 400;
    throw error;
  }

  return {
    productId,
    nombre,
    precio_venta: precioVenta,
    thumbnail_url: thumbnailUrl
  };
}

export function normalizeProductCreatePayload(rawPayload) {
  const payload = rawPayload || {};
  const barcode = normalizeBarcode(payload.barcode);
  const nombre = String(payload.nombre || '').trim();
  const precioVenta = normalizeMoney(payload.precio_venta);
  const thumbnailUrl = normalizeOptionalImageSource(payload.thumbnail_url);

  if (!barcode) {
    const error = new Error('barcode requerido');
    error.statusCode = 400;
    throw error;
  }

  if (!nombre) {
    const error = new Error('nombre requerido');
    error.statusCode = 400;
    throw error;
  }

  if (precioVenta === null) {
    const error = new Error('precio_venta invalido');
    error.statusCode = 400;
    throw error;
  }

  return {
    barcode,
    barcode_normalized: barcode,
    nombre,
    precio_venta: precioVenta,
    categoria: normalizeOptionalString(payload.categoria) || 'manual',
    thumbnail_url: thumbnailUrl
  };
}

export function normalizeStockRequestPayload(rawPayload, authUser = {}) {
  const payload = rawPayload || {};
  const providerName = String(payload.provider || payload.providerName || '').trim().slice(0, 180);
  const requestedByUserId = normalizeRequiredInteger(authUser?.id);
  const requestedByLabel = String(authUser?.display_name || authUser?.name || authUser?.username || '').trim().slice(0, 120);
  const rawItems = Array.isArray(payload.items) ? payload.items : [];

  if (!providerName) {
    const error = new Error('provider requerido');
    error.statusCode = 400;
    throw error;
  }

  if (requestedByUserId === null || !requestedByLabel) {
    const error = new Error('usuario autenticado invalido');
    error.statusCode = 401;
    throw error;
  }

  if (!rawItems.length) {
    const error = new Error('items requeridos');
    error.statusCode = 400;
    throw error;
  }

  const items = rawItems.map((item, index) => {
    const productName = String(item?.name || item?.productName || '').trim().slice(0, 180);
    const quantity = normalizeQuantity(item?.quantity);

    if (!productName) {
      const error = new Error(`Item #${index + 1}: product_name requerido`);
      error.statusCode = 400;
      throw error;
    }

    if (quantity === null) {
      const error = new Error(`Item #${index + 1}: quantity invalida`);
      error.statusCode = 400;
      throw error;
    }

    return {
      product_name: productName,
      quantity
    };
  });

  return {
    provider_name: providerName,
    requested_by_user_id: requestedByUserId,
    requested_by_label: requestedByLabel,
    items
  };
}

export function normalizeStockRequestUpdatePayload(rawRequestId, rawPayload) {
  const requestId = normalizeRequiredInteger(rawRequestId);
  if (requestId === null) {
    const error = new Error('requestId invalido');
    error.statusCode = 400;
    throw error;
  }

  const payload = rawPayload || {};
  const providerName = String(payload.provider || payload.providerName || '').trim().slice(0, 180);
  const rawItems = Array.isArray(payload.items) ? payload.items : [];

  if (!providerName) {
    const error = new Error('provider requerido');
    error.statusCode = 400;
    throw error;
  }

  if (!rawItems.length) {
    const error = new Error('items requeridos');
    error.statusCode = 400;
    throw error;
  }

  const items = rawItems.map((item, index) => {
    const productName = String(item?.name || item?.productName || '').trim().slice(0, 180);
    const quantity = normalizeQuantity(item?.quantity);

    if (!productName) {
      const error = new Error(`Item #${index + 1}: product_name requerido`);
      error.statusCode = 400;
      throw error;
    }

    if (quantity === null) {
      const error = new Error(`Item #${index + 1}: quantity invalida`);
      error.statusCode = 400;
      throw error;
    }

    return {
      product_name: productName,
      quantity
    };
  });

  return {
    request_id: requestId,
    provider_name: providerName,
    items
  };
}
