const { promisePool } = require('../config/database');

/**
 * Obtener dashboard del afiliado
 * GET /api/affiliate/dashboard
 */
const getDashboard = async (req, res) => {
  try {
    const affiliateId = req.user.userId;

    // Obtener wallet
    const [wallet] = await promisePool.query(
      'SELECT available_balance, historical_balance, paid_balance FROM wallets WHERE user_id = ?',
      [affiliateId]
    );

    // Obtener código de referido
    const [user] = await promisePool.query(
      'SELECT referral_code, name FROM users WHERE id = ?',
      [affiliateId]
    );

    // Últimas 5 comisiones
    const [recentCommissions] = await promisePool.query(
      `SELECT 
        c.id,
        c.amount,
        c.level,
        c.created_at,
        p.name as product_name,
        s.quantity
       FROM commissions c
       JOIN sales s ON c.sale_id = s.id
       JOIN products p ON s.product_id = p.id
       WHERE c.affiliate_user_id = ?
       ORDER BY c.created_at DESC
       LIMIT 5`,
      [affiliateId]
    );

    // Total de referidos directos (nivel 1)
    const [referrals] = await promisePool.query(
      'SELECT COUNT(*) as total FROM users WHERE referred_by_id = ? AND status = ?',
      [affiliateId, 'active']
    );

    res.json({
      success: true,
      data: {
        name: user[0].name,
        referralCode: user[0].referral_code,
        availableBalance: parseFloat(wallet[0]?.available_balance || 0),
        historicalBalance: parseFloat(wallet[0]?.historical_balance || 0),
        paidBalance: parseFloat(wallet[0]?.paid_balance || 0),
        recentCommissions,
        totalReferrals: referrals[0].total
      }
    });

  } catch (error) {
    console.error('Error en dashboard afiliado:', error);
    res.status(500).json({
      success: false,
      message: 'Error obteniendo dashboard',
      error: error.message
    });
  }
};

/**
 * Obtener historial de comisiones
 * GET /api/affiliate/commissions
 */
const getCommissions = async (req, res) => {
  try {
    const affiliateId = req.user.userId;
    const { page = 1, limit = 20, startDate, endDate } = req.query;
    const offset = (page - 1) * limit;

    let query = `
      SELECT 
        c.id,
        c.amount,
        c.level,
        c.status,
        c.created_at,
        p.name as product_name,
        s.quantity,
        s.total_amount as sale_total,
        u.name as buyer_name
      FROM commissions c
      JOIN sales s ON c.sale_id = s.id
      JOIN products p ON s.product_id = p.id
      JOIN users u ON s.buyer_user_id = u.id
      WHERE c.affiliate_user_id = ?
    `;

    const params = [affiliateId];

    // Filtros de fecha
    if (startDate) {
      query += ' AND DATE(c.created_at) >= ?';
      params.push(startDate);
    }

    if (endDate) {
      query += ' AND DATE(c.created_at) <= ?';
      params.push(endDate);
    }

    query += ' ORDER BY c.created_at DESC LIMIT ? OFFSET ?';
    params.push(parseInt(limit), parseInt(offset));

    const [commissions] = await promisePool.query(query, params);

    // Contar total
    let countQuery = 'SELECT COUNT(*) as total FROM commissions WHERE affiliate_user_id = ?';
    const countParams = [affiliateId];

    if (startDate) {
      countQuery += ' AND DATE(created_at) >= ?';
      countParams.push(startDate);
    }

    if (endDate) {
      countQuery += ' AND DATE(created_at) <= ?';
      countParams.push(endDate);
    }

    const [count] = await promisePool.query(countQuery, countParams);

    res.json({
      success: true,
      data: {
        commissions,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total: count[0].total,
          totalPages: Math.ceil(count[0].total / limit)
        }
      }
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

/**
 * Obtener wallet (monedero)
 * GET /api/affiliate/wallet
 */
const getWallet = async (req, res) => {
  try {
    const affiliateId = req.user.userId;

    const [wallet] = await promisePool.query(
      'SELECT * FROM wallets WHERE user_id = ?',
      [affiliateId]
    );

    // Obtener movimientos recientes
    const [movements] = await promisePool.query(
      `SELECT 
        'commission' as type,
        c.amount,
        c.created_at as date,
        c.level,
        p.name as description
       FROM commissions c
       JOIN sales s ON c.sale_id = s.id
       JOIN products p ON s.product_id = p.id
       WHERE c.affiliate_user_id = ?
       
       UNION ALL
       
       SELECT 
        'withdrawal' as type,
        -w.amount as amount,
        w.processed_at as date,
        0 as level,
        CONCAT('Retiro - ', w.payment_method) as description
       FROM withdrawal_requests w
       WHERE w.user_id = ? AND w.status = 'paid'
       
       ORDER BY date DESC
       LIMIT 20`,
      [affiliateId, affiliateId]
    );

    res.json({
      success: true,
      data: {
        wallet: wallet[0] || {
          available_balance: 0,
          historical_balance: 0,
          paid_balance: 0
        },
        movements
      }
    });

  } catch (error) {
    console.error('Error obteniendo wallet:', error);
    res.status(500).json({
      success: false,
      message: 'Error obteniendo wallet',
      error: error.message
    });
  }
};

/**
 * Solicitar retiro
 * POST /api/affiliate/withdrawal
 */
const requestWithdrawal = async (req, res) => {
  try {
    const affiliateId = req.user.userId;
    const { amount, paymentMethod } = req.body;

    // Validar campos
    if (!amount || !paymentMethod) {
      return res.status(400).json({
        success: false,
        message: 'Monto y método de pago son requeridos'
      });
    }

    // Validar monto
    if (amount <= 0) {
      return res.status(400).json({
        success: false,
        message: 'El monto debe ser mayor a 0'
      });
    }

    // Obtener configuración de mínimo de retiro
    const [config] = await promisePool.query(
      'SELECT config_value FROM system_config WHERE config_key = ?',
      ['minimum_withdrawal']
    );

    const minimumWithdrawal = parseFloat(config[0]?.config_value || 50000);

    if (amount < minimumWithdrawal) {
      return res.status(400).json({
        success: false,
        message: `El monto mínimo de retiro es $${minimumWithdrawal}`
      });
    }

    // Verificar saldo disponible
    const [wallet] = await promisePool.query(
      'SELECT available_balance FROM wallets WHERE user_id = ?',
      [affiliateId]
    );

    const availableBalance = parseFloat(wallet[0]?.available_balance || 0);

    if (amount > availableBalance) {
      return res.status(400).json({
        success: false,
        message: 'Saldo insuficiente'
      });
    }

    // Crear solicitud de retiro
    const [result] = await promisePool.query(
      `INSERT INTO withdrawal_requests (user_id, amount, payment_method, status)
       VALUES (?, ?, ?, ?)`,
      [affiliateId, amount, paymentMethod, 'pending']
    );

    res.status(201).json({
      success: true,
      message: 'Solicitud de retiro creada exitosamente',
      data: {
        requestId: result.insertId,
        amount,
        paymentMethod,
        status: 'pending'
      }
    });

  } catch (error) {
    console.error('Error solicitando retiro:', error);
    res.status(500).json({
      success: false,
      message: 'Error solicitando retiro',
      error: error.message
    });
  }
};

/**
 * Obtener historial de retiros
 * GET /api/affiliate/withdrawals
 */
const getWithdrawals = async (req, res) => {
  try {
    const affiliateId = req.user.userId;

    const [withdrawals] = await promisePool.query(
      `SELECT id, amount, payment_method, status, requested_at, processed_at
       FROM withdrawal_requests
       WHERE user_id = ?
       ORDER BY requested_at DESC`,
      [affiliateId]
    );

    res.json({
      success: true,
      data: withdrawals
    });

  } catch (error) {
    console.error('Error obteniendo retiros:', error);
    res.status(500).json({
      success: false,
      message: 'Error obteniendo retiros',
      error: error.message
    });
  }
};

/**
 * Obtener perfil del afiliado
 * GET /api/affiliate/profile
 */
const getProfile = async (req, res) => {
  try {
    const affiliateId = req.user.userId;

    const [users] = await promisePool.query(
      `SELECT id, phone, name, referral_code, created_at
       FROM users
       WHERE id = ?`,
      [affiliateId]
    );

    if (users.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Usuario no encontrado'
      });
    }

    // Obtener quien lo refirió
    const user = users[0];
    let referrer = null;

    const [referrerData] = await promisePool.query(
      `SELECT u.name, u.referral_code
       FROM users u
       JOIN users u2 ON u.id = u2.referred_by_id
       WHERE u2.id = ?`,
      [affiliateId]
    );

    if (referrerData.length > 0) {
      referrer = referrerData[0];
    }

    res.json({
      success: true,
      data: {
        ...user,
        referredBy: referrer
      }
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
 * Actualizar perfil del afiliado
 * PUT /api/affiliate/profile
 */
const updateProfile = async (req, res) => {
  try {
    const affiliateId = req.user.userId;
    const { name, paymentMethod } = req.body;

    if (!name) {
      return res.status(400).json({
        success: false,
        message: 'El nombre es requerido'
      });
    }

    await promisePool.query(
      'UPDATE users SET name = ? WHERE id = ?',
      [name, affiliateId]
    );

    res.json({
      success: true,
      message: 'Perfil actualizado exitosamente',
      data: {
        name,
        paymentMethod
      }
    });

  } catch (error) {
    console.error('Error actualizando perfil:', error);
    res.status(500).json({
      success: false,
      message: 'Error actualizando perfil',
      error: error.message
    });
  }
};

module.exports = {
  getDashboard,
  getCommissions,
  getWallet,
  requestWithdrawal,
  getWithdrawals,
  getProfile,
  updateProfile
};
