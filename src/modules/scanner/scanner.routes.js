import { Router } from 'express';
import { requireAuth, requirePermission } from '../auth/auth.middleware.js';
import { PERMISSIONS } from '../auth/auth.rbac.js';
import {
  scannerCreateCashDepositController,
  scannerCreateDiagnosticEventController,
  scannerCreateCustomerAccountPaymentController,
  scannerCreateCustomerController,
  scannerDeleteCustomerController,
  scannerUpdateCustomerAllowsAccountSalesController,
  scannerUpdateCustomerNameController,
  scannerCreateCartTransferController,
  scannerListPendingCartTransfersController,
  scannerListCartTransfersHistoryController,
  scannerApproveCartTransferController,
  scannerRejectCartTransferController,
  scannerCreateProductController,
  scannerCreatePaymentController,
  scannerCreateSaleController,
  scannerCreateStockRequestController,
  scannerDashboardController,
  scannerGetDashboardInitialCashController,
  scannerGetDashboardInitialCashPreloadController,
  scannerDashboardStreamController,
  scannerCustomerDetailController,
  scannerListDiagnosticEventsController,
  scannerListController,
  scannerProductsCatalogExportController,
  scannerProductsCatalogExportWithPriceController,
  scannerProductSuggestionController,
  scannerListCustomersController,
  scannerListStockRequestsController,
  scannerMonthlySummaryController,
  scannerUpdateMonthlyWeekOverrideController,
  scannerLookupController,
  scannerResolveStockRequestController,
  scannerTopSellingRankingController,
  scannerUpdateDashboardInitialCashController,
  scannerUpdateDashboardInitialCashPreloadController,
  scannerUpdateStockRequestController,
  scannerUpdateProductController,
  scannerUpdateLiveStateController,
  scannerGetShiftStateController,
  scannerOpenShiftController,
  scannerCloseShiftController,
  scannerResetShiftsController,
  scannerUpdateSalePaymentMethodController,
  scannerVoidSaleController
} from './scanner.controller.js';

const router = Router();

router.get('/products', scannerListController);
router.get('/products/lookup', scannerLookupController);
router.use(requireAuth);
router.get('/customers', requirePermission(PERMISSIONS.CUSTOMER_READ), scannerListCustomersController);
router.get('/customers/:id', requirePermission(PERMISSIONS.CUSTOMER_READ), scannerCustomerDetailController);
router.post('/customers', requirePermission(PERMISSIONS.CUSTOMER_CREATE), scannerCreateCustomerController);
router.delete('/customers/:id', requirePermission(PERMISSIONS.CUSTOMER_DELETE), scannerDeleteCustomerController);
router.patch('/customers/:id/account-flag', requirePermission(PERMISSIONS.CUSTOMER_ACCOUNT_FLAG_UPDATE), scannerUpdateCustomerAllowsAccountSalesController);
router.patch('/customers/:id/name', requirePermission(PERMISSIONS.CUSTOMER_NAME_UPDATE), scannerUpdateCustomerNameController);
router.post('/cart-transfers', requirePermission(PERMISSIONS.SCANNER_CART_TRANSFER_CREATE), scannerCreateCartTransferController);
router.get('/cart-transfers/pending', requirePermission(PERMISSIONS.SCANNER_CART_TRANSFER_MANAGE), scannerListPendingCartTransfersController);
router.get('/cart-transfers/history', requirePermission(PERMISSIONS.SCANNER_DASHBOARD_READ), scannerListCartTransfersHistoryController);
router.patch('/cart-transfers/:id/approve', requirePermission(PERMISSIONS.SCANNER_CART_TRANSFER_MANAGE), scannerApproveCartTransferController);
router.patch('/cart-transfers/:id/reject', requirePermission(PERMISSIONS.SCANNER_CART_TRANSFER_MANAGE), scannerRejectCartTransferController);
router.post('/customers/:id/payments', requirePermission(PERMISSIONS.CUSTOMER_PAYMENT_CREATE), scannerCreateCustomerAccountPaymentController);
router.post('/products', requirePermission(PERMISSIONS.SCANNER_PRODUCT_CREATE), scannerCreateProductController);
// Sugerencia de nombre desde la base general al abrir el alta de un codigo
// no encontrado (el precio lo sigue poniendo siempre la persona).
router.get('/products/suggest/:barcode', requirePermission(PERMISSIONS.SCANNER_PRODUCT_CREATE), scannerProductSuggestionController);
router.put('/products/:id', requirePermission(PERMISSIONS.SCANNER_PRODUCT_UPDATE), scannerUpdateProductController);
router.post('/live-state', requirePermission(PERMISSIONS.SCANNER_SALE_CREATE), scannerUpdateLiveStateController);
router.get('/shifts/current', requirePermission(PERMISSIONS.SCANNER_SALE_CREATE), scannerGetShiftStateController);
router.get('/shifts/today', requirePermission(PERMISSIONS.SCANNER_DASHBOARD_READ), scannerGetShiftStateController);
router.post('/shifts/open', requirePermission(PERMISSIONS.SCANNER_SALE_CREATE), scannerOpenShiftController);
router.post('/shifts/:id/close', requirePermission(PERMISSIONS.SCANNER_SALE_CREATE), scannerCloseShiftController);
router.post('/shifts/reset', requirePermission(PERMISSIONS.SCANNER_DASHBOARD_UPDATE), scannerResetShiftsController);
// Solo admin: corregir el medio de pago de una venta cargada mal, o anularla.
router.patch('/sales/:id/payment-method', requirePermission(PERMISSIONS.SCANNER_DASHBOARD_UPDATE), scannerUpdateSalePaymentMethodController);
router.delete('/sales/:id', requirePermission(PERMISSIONS.SCANNER_DASHBOARD_UPDATE), scannerVoidSaleController);
router.post('/sales', requirePermission(PERMISSIONS.SCANNER_SALE_CREATE), scannerCreateSaleController);
router.post('/diagnostic-events', requirePermission(PERMISSIONS.SCANNER_SALE_CREATE), scannerCreateDiagnosticEventController);
router.post('/stock-requests', requirePermission(PERMISSIONS.STOCK_REQUEST_CREATE), scannerCreateStockRequestController);
router.get('/stock-requests', requirePermission(PERMISSIONS.STOCK_REQUEST_READ), scannerListStockRequestsController);
router.put('/stock-requests/:id', requirePermission(PERMISSIONS.STOCK_REQUEST_UPDATE), scannerUpdateStockRequestController);
router.put('/stock-requests/:id/resolve', requirePermission(PERMISSIONS.STOCK_REQUEST_RESOLVE), scannerResolveStockRequestController);
router.get('/dashboard/ranking', requirePermission(PERMISSIONS.SCANNER_RANKING_READ), scannerTopSellingRankingController);
// Solo admin: catalogo completo (barcode+nombre+categoria, nunca precio/costo/
// stock/foto) para compartir con catalogos externos.
router.get('/products/catalog-export', requirePermission(PERMISSIONS.SCANNER_DASHBOARD_READ), scannerProductsCatalogExportController);
// Variante puntual con precio de venta actual (ver comentario en el service).
router.get('/products/catalog-export-with-price', requirePermission(PERMISSIONS.SCANNER_DASHBOARD_READ), scannerProductsCatalogExportWithPriceController);
router.get('/dashboard', requirePermission(PERMISSIONS.SCANNER_DASHBOARD_READ), scannerDashboardController);
router.get('/dashboard/initial-cash', requirePermission(PERMISSIONS.SCANNER_INITIAL_CASH_READ), scannerGetDashboardInitialCashController);
router.get('/dashboard/initial-cash/preload', requirePermission(PERMISSIONS.SCANNER_INITIAL_CASH_READ), scannerGetDashboardInitialCashPreloadController);
router.get('/dashboard/monthly-summary', requirePermission(PERMISSIONS.SCANNER_DASHBOARD_READ), scannerMonthlySummaryController);
router.put('/dashboard/monthly-summary/week', requirePermission(PERMISSIONS.SCANNER_DASHBOARD_UPDATE), scannerUpdateMonthlyWeekOverrideController);
router.get('/dashboard/stream', requirePermission(PERMISSIONS.SCANNER_DASHBOARD_READ), scannerDashboardStreamController);
router.get('/diagnostic-events', requirePermission(PERMISSIONS.SCANNER_DASHBOARD_READ), scannerListDiagnosticEventsController);
router.put('/dashboard/initial-cash', requirePermission(PERMISSIONS.SCANNER_INITIAL_CASH_UPDATE), scannerUpdateDashboardInitialCashController);
router.put('/dashboard/initial-cash/preload', requirePermission(PERMISSIONS.SCANNER_INITIAL_CASH_UPDATE), scannerUpdateDashboardInitialCashPreloadController);
router.post('/payments', requirePermission(PERMISSIONS.SCANNER_PAYMENT_CREATE), scannerCreatePaymentController);
router.post('/cash-deposits', requirePermission(PERMISSIONS.SCANNER_CASH_DEPOSIT_CREATE), scannerCreateCashDepositController);

export default router;
