const bcrypt = require('bcryptjs');
const { promisePool } = require('../config/database');
const { generateReferralCode, isValidPhone } = require('../utils/helpers');
const { processSaleCommissions, processSellerCommission } = require('../utils/commissionEngine');

/**
 * Obtener dashboard del vendedor
 * GET /api/seller/dashboard
 */
const getDashboard = async (req, res) => {
  try {
    const sellerId = req.user.userId;

    // Total vendido hoy
    const [todaySales] = await promisePool.query(
      `SELECT COALESCE(SUM(total_amount), 0) as total
       FROM sales
       WHERE seller_user_id = ? AND DATE(sale_date) = CURDATE()`,
      [sellerId]
    );

    // Total vendido este mes
    const [monthSales] = await promisePool.query(
      `SELECT COALESCE(SUM(total_amount), 0) as total
       FROM sales
       WHERE seller_user_id = ? AND MONTH(sale_date) = MONTH(CURDATE()) AND YEAR(sale_date) = YEAR(CURDATE())`,
      [sellerId]
    );

    // Total de bandejas vendidas este mes
    const [monthTrays] = await promisePool.query(
      `SELECT COALESCE(SUM(quantity), 0) as total
       FROM sales
       WHERE seller_user_id = ? AND MONTH(sale_date) = MONTH(CURDATE()) AND YEAR(sale_date) = YEAR(CURDATE())`,
      [sellerId]
    );

    // Comisiones del vendedor
    const [commissions] = await promisePool.query(
      `SELECT COALESCE(SUM(amount), 0) as total
       FROM commissions
       WHERE affiliate_user_id = ? AND level = 0`,
      [sellerId]
    );

    res.json({
      success: true,
      data: {
        todayTotal: parseFloat(todaySales[0].total),
        monthTotal: parseFloat(monthSales[0].total),
        monthTrays: parseInt(monthTrays[0].total),
        totalCommissions: parseFloat(commissions[0].total)
      }
    });

  } catch (error) {
    console.error('Error en dashboard vendedor:', error);
    res.status(500).json({
      success: false,
      message: 'Error obteniendo dashboard',
      error: error.message
    });
  }
};

/**
 * Registrar una venta
 * POST /api/seller/sales
 */
const registerSale = async (req, res) => {
  const connection = await promisePool.getConnection();
  
  try {
    await connection.beginTransaction();

    const sellerId = req.user.userId;
    const { productId, quantity, buyerPhone, referralCodeUsed } = req.body;

    // Validar campos requeridos
    if (!productId || !quantity || !buyerPhone) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: 'Producto, cantidad y teléfono del comprador son requeridos'
      });
    }

    // Validar cantidad
    if (quantity <= 0) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: 'La cantidad debe ser mayor a 0'
      });
    }

    // Buscar comprador por teléfono
    const [buyers] = await connection.query(
      'SELECT id FROM users WHERE phone = ? AND status = ?',
      [buyerPhone, 'active']
    );

    if (buyers.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        success: false,
        message: 'Comprador no encontrado. Debe registrarse primero.'
      });
    }

    const buyerId = buyers[0].id;

    // Obtener información del producto
    const [products] = await connection.query(
      'SELECT * FROM products WHERE id = ? AND status = ?',
      [productId, 'active']
    );

    if (products.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        success: false,
        message: 'Producto no encontrado o inactivo'
      });
    }

    const product = products[0];
    const totalAmount = parseFloat((product.base_price * quantity).toFixed(2));

    // Registrar la venta
    const [saleResult] = await connection.query(
      `INSERT INTO sales (product_id, quantity, total_amount, buyer_user_id, referral_code_used, seller_user_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [productId, quantity, totalAmount, buyerId, referralCodeUsed || null, sellerId]
    );

    const saleId = saleResult.insertId;

    // Procesar comisiones de referidos
    const commissionsResult = await processSaleCommissions(
      saleId,
      totalAmount,
      buyerId,
      referralCodeUsed,
      product.referral_fund_percentage
    );

    // Procesar comisión del vendedor
    const sellerCommissionResult = await processSellerCommission(
      saleId,
      sellerId,
      totalAmount,
      product.seller_commission_percentage
    );

    await connection.commit();

    res.status(201).json({
      success: true,
      message: 'Venta registrada exitosamente',
      data: {
        saleId,
        totalAmount,
        sellerCommission: sellerCommissionResult.commissionAmount,
        referralCommissions: commissionsResult
      }
    });

  } catch (error) {
    await connection.rollback();
    console.error('Error registrando venta:', error);
    res.status(500).json({
      success: false,
      message: 'Error registrando venta',
      error: error.message
    });
  } finally {
    connection.release();
  }
};

/**
 * Obtener historial de ventas del vendedor
 * GET /api/seller/sales
 */
const getSales = async (req, res) => {
  try {
    const sellerId = req.user.userId;
    const { page = 1, limit = 20 } = req.query;
    const offset = (page - 1) * limit;

    const [sales] = await promisePool.query(
      `SELECT 
        s.id,
        s.sale_date,
        p.name as product_name,
        s.quantity,
        s.total_amount,
        u.name as buyer_name,
        u.phone as buyer_phone,
        s.referral_code_used
       FROM sales s
       JOIN products p ON s.product_id = p.id
       JOIN users u ON s.buyer_user_id = u.id
       WHERE s.seller_user_id = ?
       ORDER BY s.sale_date DESC
       LIMIT ? OFFSET ?`,
      [sellerId, parseInt(limit), parseInt(offset)]
    );

    // Contar total de ventas
    const [count] = await promisePool.query(
      'SELECT COUNT(*) as total FROM sales WHERE seller_user_id = ?',
      [sellerId]
    );

    res.json({
      success: true,
      data: {
        sales,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total: count[0].total,
          totalPages: Math.ceil(count[0].total / limit)
        }
      }
    });

  } catch (error) {
    console.error('Error obteniendo ventas:', error);
    res.status(500).json({
      success: false,
      message: 'Error obteniendo ventas',
      error: error.message
    });
  }
};

/**
 * Buscar afiliado por teléfono o código
 * GET /api/seller/affiliates/search?query=
 */
const searchAffiliate = async (req, res) => {
  try {
    const { query } = req.query;

    if (!query) {
      return res.status(400).json({
        success: false,
        message: 'Parámetro de búsqueda requerido'
      });
    }

    // Buscar por teléfono o código de referido
    const [affiliates] = await promisePool.query(
      `SELECT id, phone, name, referral_code
       FROM users
       WHERE (phone LIKE ? OR referral_code LIKE ?) AND status = ?
       LIMIT 10`,
      [`%${query}%`, `%${query}%`, 'active']
    );

    res.json({
      success: true,
      data: affiliates
    });

  } catch (error) {
    console.error('Error buscando afiliado:', error);
    res.status(500).json({
      success: false,
      message: 'Error buscando afiliado',
      error: error.message
    });
  }
};

/**
 * Crear nuevo afiliado desde app vendedor
 * POST /api/seller/affiliates
 */
const createAffiliate = async (req, res) => {
  try {
    const { phone, name, referredByCode } = req.body;

    // Validar campos requeridos
    if (!phone || !name) {
      return res.status(400).json({
        success: false,
        message: 'Teléfono y nombre son requeridos'
      });
    }

    // Validar formato de teléfono
    if (!isValidPhone(phone)) {
      return res.status(400).json({
        success: false,
        message: 'Formato de teléfono inválido'
      });
    }

    // Verificar si ya existe
    const [existing] = await promisePool.query(
      'SELECT id FROM users WHERE phone = ?',
      [phone]
    );

    if (existing.length > 0) {
      return res.status(409).json({
        success: false,
        message: 'Este teléfono ya está registrado'
      });
    }

    // Validar código de referido
    let referredById = null;
    if (referredByCode) {
      const [referrer] = await promisePool.query(
        'SELECT id FROM users WHERE referral_code = ? AND status = ?',
        [referredByCode, 'active']
      );

      if (referrer.length > 0) {
        referredById = referrer[0].id;
      }
    }

    // Generar código único
    let referralCode;
    let codeExists = true;
    while (codeExists) {
      referralCode = generateReferralCode();
      const [existing] = await promisePool.query(
        'SELECT id FROM users WHERE referral_code = ?',
        [referralCode]
      );
      codeExists = existing.length > 0;
    }

    // Contraseña por defecto (el afiliado debe cambiarla)
    const defaultPassword = await bcrypt.hash('12345678', 10);

    // Crear afiliado
    const [result] = await promisePool.query(
      `INSERT INTO users (phone, password, name, role, referral_code, referred_by_id, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [phone, defaultPassword, name, 'affiliate', referralCode, referredById, 'active']
    );

    res.status(201).json({
      success: true,
      message: 'Afiliado creado exitosamente',
      data: {
        id: result.insertId,
        phone,
        name,
        referralCode,
        defaultPassword: '12345678'
      }
    });

  } catch (error) {
    console.error('Error creando afiliado:', error);
    res.status(500).json({
      success: false,
      message: 'Error creando afiliado',
      error: error.message
    });
  }
};

/**
 * Obtener perfil del vendedor
 * GET /api/seller/profile
 */
const getProfile = async (req, res) => {
  try {
    const sellerId = req.user.userId;

    const [users] = await promisePool.query(
      `SELECT u.id, u.phone, u.name, u.referral_code, s.cedula, s.photo_url, s.zone
       FROM users u
       LEFT JOIN sellers s ON u.id = s.user_id
       WHERE u.id = ?`,
      [sellerId]
    );

    if (users.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Vendedor no encontrado'
      });
    }

    res.json({
      success: true,
      data: users[0]
    });

  } catch (error) {
    console.error('Error obteniendo perfil:', error);
    res.status(500).json({
      success: false,
      message: 'Error obteniendo perfil',
      error: error.message
    });
  }
};

/**
 * Obtener productos disponibles
 * GET /api/seller/products
 */
const getProducts = async (req, res) => {
  try {
    const [products] = await promisePool.query(
      `SELECT id, name, base_price, referral_fund_percentage, seller_commission_percentage
       FROM products
       WHERE status = ?
       ORDER BY name`,
      ['active']
    );

    res.json({
      success: true,
      data: products
    });

  } catch (error) {
    console.error('Error obteniendo productos:', error);
    res.status(500).json({
      success: false,
      message: 'Error obteniendo productos',
      error: error.message
    });
  }
};

module.exports = {
  getDashboard,
  registerSale,
  getSales,
  searchAffiliate,
  createAffiliate,
  getProfile,
  getProducts
};
