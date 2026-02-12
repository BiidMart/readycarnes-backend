const bcrypt = require('bcryptjs');
const { promisePool } = require('../config/database');
const { generateReferralCode, generateSellerCode, isValidPhone } = require('../utils/helpers');

/**
 * Obtener dashboard administrativo
 * GET /api/admin/dashboard
 */
const getDashboard = async (req, res) => {
  try {
    // Ventas del día
    const [todaySales] = await promisePool.query(
      `SELECT COALESCE(SUM(total_amount), 0) as total, COALESCE(SUM(quantity), 0) as trays
       FROM sales
       WHERE DATE(sale_date) = CURDATE()`
    );

    // Ventas de la semana
    const [weekSales] = await promisePool.query(
      `SELECT COALESCE(SUM(total_amount), 0) as total
       FROM sales
       WHERE YEARWEEK(sale_date) = YEARWEEK(CURDATE())`
    );

    // Ventas del mes
    const [monthSales] = await promisePool.query(
      `SELECT COALESCE(SUM(total_amount), 0) as total, COALESCE(SUM(quantity), 0) as trays
       FROM sales
       WHERE MONTH(sale_date) = MONTH(CURDATE()) AND YEAR(sale_date) = YEAR(CURDATE())`
    );

    // Total comisiones pendientes
    const [pendingCommissions] = await promisePool.query(
      `SELECT COALESCE(SUM(amount), 0) as total
       FROM commissions
       WHERE status = 'pending'`
    );

    // Total comisiones pagadas este mes
    const [paidCommissions] = await promisePool.query(
      `SELECT COALESCE(SUM(amount), 0) as total
       FROM commissions
       WHERE status = 'paid' AND MONTH(created_at) = MONTH(CURDATE())`
    );

    // Afiliados activos
    const [activeAffiliates] = await promisePool.query(
      `SELECT COUNT(*) as total
       FROM users
       WHERE role = 'affiliate' AND status = 'active'`
    );

    // Vendedores activos
    const [activeSellers] = await promisePool.query(
      `SELECT COUNT(*) as total
       FROM users
       WHERE role = 'seller' AND status = 'active'`
    );

    // Utilidad estimada (ventas - comisiones)
    const utilityEstimated = parseFloat(monthSales[0].total) - parseFloat(paidCommissions[0].total) - parseFloat(pendingCommissions[0].total);

    res.json({
      success: true,
      data: {
        today: {
          sales: parseFloat(todaySales[0].total),
          trays: parseInt(todaySales[0].trays)
        },
        week: {
          sales: parseFloat(weekSales[0].total)
        },
        month: {
          sales: parseFloat(monthSales[0].total),
          trays: parseInt(monthSales[0].trays)
        },
        commissions: {
          pending: parseFloat(pendingCommissions[0].total),
          paid: parseFloat(paidCommissions[0].total)
        },
        affiliates: {
          active: activeAffiliates[0].total
        },
        sellers: {
          active: activeSellers[0].total
        },
        utilityEstimated: parseFloat(utilityEstimated.toFixed(2))
      }
    });

  } catch (error) {
    console.error('Error en dashboard admin:', error);
    res.status(500).json({
      success: false,
      message: 'Error obteniendo dashboard',
      error: error.message
    });
  }
};

/**
 * Obtener lista de afiliados
 * GET /api/admin/affiliates
 */
const getAffiliates = async (req, res) => {
  try {
    const { page = 1, limit = 20, search, status } = req.query;
    const offset = (page - 1) * limit;

    let query = `
      SELECT 
        u.id,
        u.phone,
        u.name,
        u.referral_code,
        u.status,
        u.created_at,
        ref.name as referred_by_name,
        ref.referral_code as referred_by_code,
        w.available_balance,
        w.historical_balance,
        (SELECT COUNT(*) FROM users WHERE referred_by_id = u.id) as total_referrals
      FROM users u
      LEFT JOIN users ref ON u.referred_by_id = ref.id
      LEFT JOIN wallets w ON u.id = w.user_id
      WHERE u.role = 'affiliate'
    `;

    const params = [];

    if (search) {
      query += ' AND (u.name LIKE ? OR u.phone LIKE ? OR u.referral_code LIKE ?)';
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }

    if (status) {
      query += ' AND u.status = ?';
      params.push(status);
    }

    query += ' ORDER BY u.created_at DESC LIMIT ? OFFSET ?';
    params.push(parseInt(limit), parseInt(offset));

    const [affiliates] = await promisePool.query(query, params);

    // Contar total
    let countQuery = 'SELECT COUNT(*) as total FROM users WHERE role = ?';
    const countParams = ['affiliate'];

    if (search) {
      countQuery += ' AND (name LIKE ? OR phone LIKE ? OR referral_code LIKE ?)';
      countParams.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }

    if (status) {
      countQuery += ' AND status = ?';
      countParams.push(status);
    }

    const [count] = await promisePool.query(countQuery, countParams);

    res.json({
      success: true,
      data: {
        affiliates,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total: count[0].total,
          totalPages: Math.ceil(count[0].total / limit)
        }
      }
    });

  } catch (error) {
    console.error('Error obteniendo afiliados:', error);
    res.status(500).json({
      success: false,
      message: 'Error obteniendo afiliados',
      error: error.message
    });
  }
};

/**
 * Crear afiliado
 * POST /api/admin/affiliates
 */
const createAffiliate = async (req, res) => {
  try {
    const { phone, name, password, referredByCode } = req.body;

    if (!phone || !name || !password) {
      return res.status(400).json({
        success: false,
        message: 'Teléfono, nombre y contraseña son requeridos'
      });
    }

    if (!isValidPhone(phone)) {
      return res.status(400).json({
        success: false,
        message: 'Formato de teléfono inválido'
      });
    }

    // Verificar si existe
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

    const hashedPassword = await bcrypt.hash(password, 10);

    const [result] = await promisePool.query(
      `INSERT INTO users (phone, password, name, role, referral_code, referred_by_id, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [phone, hashedPassword, name, 'affiliate', referralCode, referredById, 'active']
    );

    res.status(201).json({
      success: true,
      message: 'Afiliado creado exitosamente',
      data: {
        id: result.insertId,
        phone,
        name,
        referralCode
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
 * Actualizar afiliado
 * PUT /api/admin/affiliates/:id
 */
const updateAffiliate = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, phone, referredByCode } = req.body;

    if (!name && !phone && !referredByCode) {
      return res.status(400).json({
        success: false,
        message: 'Debe proporcionar al menos un campo para actualizar'
      });
    }

    const updates = [];
    const params = [];

    if (name) {
      updates.push('name = ?');
      params.push(name);
    }

    if (phone) {
      if (!isValidPhone(phone)) {
        return res.status(400).json({
          success: false,
          message: 'Formato de teléfono inválido'
        });
      }
      updates.push('phone = ?');
      params.push(phone);
    }

    if (referredByCode) {
      const [referrer] = await promisePool.query(
        'SELECT id FROM users WHERE referral_code = ?',
        [referredByCode]
      );

      if (referrer.length === 0) {
        return res.status(404).json({
          success: false,
          message: 'Código de referido no válido'
        });
      }

      updates.push('referred_by_id = ?');
      params.push(referrer[0].id);
    }

    params.push(id);

    await promisePool.query(
      `UPDATE users SET ${updates.join(', ')} WHERE id = ? AND role = 'affiliate'`,
      params
    );

    res.json({
      success: true,
      message: 'Afiliado actualizado exitosamente'
    });

  } catch (error) {
    console.error('Error actualizando afiliado:', error);
    res.status(500).json({
      success: false,
      message: 'Error actualizando afiliado',
      error: error.message
    });
  }
};

/**
 * Bloquear/desbloquear afiliado
 * PUT /api/admin/affiliates/:id/status
 */
const toggleAffiliateStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!['active', 'blocked'].includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Estado inválido. Debe ser "active" o "blocked"'
      });
    }

    await promisePool.query(
      'UPDATE users SET status = ? WHERE id = ? AND role = ?',
      [status, id, 'affiliate']
    );

    res.json({
      success: true,
      message: `Afiliado ${status === 'active' ? 'activado' : 'bloqueado'} exitosamente`
    });

  } catch (error) {
    console.error('Error cambiando estado:', error);
    res.status(500).json({
      success: false,
      message: 'Error cambiando estado',
      error: error.message
    });
  }
};

/**
 * Obtener historial de compras de un afiliado
 * GET /api/admin/affiliates/:id/purchases
 */
const getAffiliatePurchases = async (req, res) => {
  try {
    const { id } = req.params;

    const [purchases] = await promisePool.query(
      `SELECT 
        s.id,
        s.sale_date,
        p.name as product_name,
        s.quantity,
        s.total_amount,
        seller.name as seller_name
       FROM sales s
       JOIN products p ON s.product_id = p.id
       JOIN users seller ON s.seller_user_id = seller.id
       WHERE s.buyer_user_id = ?
       ORDER BY s.sale_date DESC`,
      [id]
    );

    res.json({
      success: true,
      data: purchases
    });

  } catch (error) {
    console.error('Error obteniendo compras:', error);
    res.status(500).json({
      success: false,
      message: 'Error obteniendo compras',
      error: error.message
    });
  }
};

/**
 * Obtener historial de comisiones de un afiliado
 * GET /api/admin/affiliates/:id/commissions
 */
const getAffiliateCommissions = async (req, res) => {
  try {
    const { id } = req.params;

    const [commissions] = await promisePool.query(
      `SELECT 
        c.id,
        c.amount,
        c.level,
        c.status,
        c.created_at,
        p.name as product_name,
        s.total_amount as sale_total
       FROM commissions c
       JOIN sales s ON c.sale_id = s.id
       JOIN products p ON s.product_id = p.id
       WHERE c.affiliate_user_id = ?
       ORDER BY c.created_at DESC`,
      [id]
    );

    res.json({
      success: true,
      data: commissions
    });

  } catch (error) {
    console.error('Error obteniendo comisiones:', error);
    res.status(500).json({
      success: false,
      message: 'Error obteniendo comisiones',
      error: error.message
    });
  }
};

module.exports = {
  getDashboard,
  getAffiliates,
  createAffiliate,
  updateAffiliate,
  toggleAffiliateStatus,
  getAffiliatePurchases,
  getAffiliateCommissions
};
