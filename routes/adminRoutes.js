const express = require('express');
const router = express.Router();
const adminController = require('../controllers/adminController');
const adminControllerExt = require('../controllers/adminControllerExt');
const adminControllerReports = require('../controllers/adminControllerReports');
const { authenticateToken, authorizeRole } = require('../middleware/auth');

// Middleware: todas las rutas requieren autenticación y rol de admin
router.use(authenticateToken);
router.use(authorizeRole(['admin']));

/**
 * DASHBOARD
 */
router.get('/dashboard', adminController.getDashboard);

/**
 * GESTIÓN DE AFILIADOS
 */
router.get('/affiliates', adminController.getAffiliates);
router.post('/affiliates', adminController.createAffiliate);
router.put('/affiliates/:id', adminController.updateAffiliate);
router.put('/affiliates/:id/status', adminController.toggleAffiliateStatus);
router.get('/affiliates/:id/purchases', adminController.getAffiliatePurchases);
router.get('/affiliates/:id/commissions', adminController.getAffiliateCommissions);

/**
 * GESTIÓN DE VENDEDORES
 */
router.get('/sellers', adminControllerExt.getSellers);
router.post('/sellers', adminControllerExt.createSeller);
router.put('/sellers/:id', adminControllerExt.updateSeller);
router.get('/sellers/:id/sales', adminControllerExt.getSellerSales);

/**
 * GESTIÓN DE PRODUCTOS
 */
router.get('/products', adminControllerExt.getProducts);
router.post('/products', adminControllerExt.createProduct);
router.put('/products/:id', adminControllerExt.updateProduct);

/**
 * GESTIÓN DE VENTAS
 */
router.get('/sales', adminControllerExt.getSales);

/**
 * GESTIÓN DE WALLETS
 */
router.get('/wallets', adminControllerReports.getWallets);
router.put('/wallets/:userId/adjust', adminControllerReports.adjustWallet);

/**
 * GESTIÓN DE RETIROS
 */
router.get('/withdrawals', adminControllerReports.getWithdrawals);
router.put('/withdrawals/:id/approve', adminControllerReports.approveWithdrawal);
router.put('/withdrawals/:id/paid', adminControllerReports.markWithdrawalAsPaid);

/**
 * REPORTES
 */
router.get('/reports/sales', adminControllerReports.getSalesReport);
router.get('/reports/sellers', adminControllerReports.getSellersReport);
router.get('/reports/top-affiliates', adminControllerReports.getTopAffiliatesReport);
router.get('/reports/commissions', adminControllerReports.getCommissionsReport);

/**
 * CONFIGURACIÓN
 */
router.get('/config', adminControllerExt.getConfig);
router.put('/config', adminControllerExt.updateConfig);

module.exports = router;
