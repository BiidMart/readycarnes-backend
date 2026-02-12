const express = require('express');
const router = express.Router();
const affiliateController = require('../controllers/affiliateController');
const { authenticateToken, authorizeRole } = require('../middleware/auth');

// Middleware: todas las rutas requieren autenticación y rol de afiliado
router.use(authenticateToken);
router.use(authorizeRole(['affiliate']));

/**
 * @route   GET /api/affiliate/dashboard
 * @desc    Dashboard del afiliado
 * @access  Private (Affiliate)
 */
router.get('/dashboard', affiliateController.getDashboard);

/**
 * @route   GET /api/affiliate/profile
 * @desc    Perfil del afiliado
 * @access  Private (Affiliate)
 */
router.get('/profile', affiliateController.getProfile);

/**
 * @route   PUT /api/affiliate/profile
 * @desc    Actualizar perfil del afiliado
 * @access  Private (Affiliate)
 */
router.put('/profile', affiliateController.updateProfile);

/**
 * @route   GET /api/affiliate/commissions
 * @desc    Historial de comisiones
 * @access  Private (Affiliate)
 */
router.get('/commissions', affiliateController.getCommissions);

/**
 * @route   GET /api/affiliate/wallet
 * @desc    Obtener wallet (monedero)
 * @access  Private (Affiliate)
 */
router.get('/wallet', affiliateController.getWallet);

/**
 * @route   POST /api/affiliate/withdrawal
 * @desc    Solicitar retiro
 * @access  Private (Affiliate)
 */
router.post('/withdrawal', affiliateController.requestWithdrawal);

/**
 * @route   GET /api/affiliate/withdrawals
 * @desc    Historial de retiros
 * @access  Private (Affiliate)
 */
router.get('/withdrawals', affiliateController.getWithdrawals);

module.exports = router;
