const express = require('express');
const router = express.Router();
const sellerController = require('../controllers/sellerController');
const { authenticateToken, authorizeRole } = require('../middleware/auth');

// Middleware: todas las rutas requieren autenticación y rol de vendedor
router.use(authenticateToken);
router.use(authorizeRole(['seller']));

/**
 * @route   GET /api/seller/dashboard
 * @desc    Dashboard del vendedor
 * @access  Private (Seller)
 */
router.get('/dashboard', sellerController.getDashboard);

/**
 * @route   GET /api/seller/profile
 * @desc    Perfil del vendedor
 * @access  Private (Seller)
 */
router.get('/profile', sellerController.getProfile);

/**
 * @route   POST /api/seller/sales
 * @desc    Registrar una venta
 * @access  Private (Seller)
 */
router.post('/sales', sellerController.registerSale);

/**
 * @route   GET /api/seller/sales
 * @desc    Historial de ventas del vendedor
 * @access  Private (Seller)
 */
router.get('/sales', sellerController.getSales);

/**
 * @route   GET /api/seller/products
 * @desc    Obtener productos disponibles
 * @access  Private (Seller)
 */
router.get('/products', sellerController.getProducts);

/**
 * @route   GET /api/seller/affiliates/search
 * @desc    Buscar afiliado por teléfono o código
 * @access  Private (Seller)
 */
router.get('/affiliates/search', sellerController.searchAffiliate);

/**
 * @route   POST /api/seller/affiliates
 * @desc    Crear nuevo afiliado
 * @access  Private (Seller)
 */
router.post('/affiliates', sellerController.createAffiliate);

module.exports = router;
