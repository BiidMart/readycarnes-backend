const { promisePool } = require('../config/database');

/**
 * GESTIÓN DE WALLETS Y RETIROS
 */

/**
 * Obtener todos los wallets
 * GET /api/admin/wallets
 */
const getWallets = async (req, res) => {
  try {
    const { page = 1, limit = 20 } = req.query;
    const offset = (page - 1) * limit;

    const [wallets] = await promisePool.query(
      `SELECT 
        w.id,
        w.user_id,
        u.name,
        u.phone,
        u.role,
        w.available_balance,
        w.historical_balance,
        w.paid_balance,
        w.updated_at
       FROM wallets w
       JOIN users u ON w.user_id = u.id
       WHERE u.role IN ('affiliate', 'seller')
       ORDER BY w.available_balance DESC
       LIMIT ? OFFSET ?`,
      [parseInt(limit), parseInt(offset)]
    );

    res.json({
      success: true,
      data: wallets
    });

  } catch (error) {
    console.error('Error obteniendo wallets:', error);
    res.status(500).json({
      success: false,
      message: 'Error obteniendo wallets',
      error: error.message
    });
  }
};

/**
 * Ajustar saldo de wallet (solo admin)
 * PUT /api/admin/wallets/:userId/adjust
 */
const adjustWallet = async (req, res) => {
  try {
    const { userId } = req.params;
    const { amount, type, reason } = req.body;

    if (!amount || !type) {
      return res.status(400).json({
        success: false,
        message: 'Monto y tipo son requeridos'
      });
    }

    if (!['add', 'subtract'].includes(type)) {
      return res.status(400).json({
        success: false,
        message: 'Tipo debe ser "add" o "subtract"'
      });
    }

    const adjustAmount = type === 'add' ? amount : -amount;

    await promisePool.query(
      `UPDATE wallets 
       SET available_balance = available_balance + ?,
           historical_balance = historical_balance + ?
       WHERE user_id = ?`,
      [adjustAmount, type === 'add' ? adjustAmount : 0, userId]
    );

    res.json({
      success: true,
      message: 'Saldo ajustado exitosamente',
      data: {
        amount: adjustAmount,
        reason
      }
    });

  } catch (error) {
    console.error('Error ajustando wallet:', error);
    res.status(500).json({
      success: false,
      message: 'Error ajustando wallet',
      error: error.message
    });
  }
};

/**
 * Obtener solicitudes de retiro
 * GET /api/admin/withdrawals
 */
const getWithdrawals = async (req, res) => {
  try {
    const { status, page = 1, limit = 50 } = req.query;
    const offset = (page - 1) * limit;

    let query = `
      SELECT 
        w.id,
        w.user_id,
        u.name,
        u.phone,
        w.amount,
        w.payment_method,
        w.status,
        w.requested_at,
        w.processed_at
      FROM withdrawal_requests w
      JOIN users u ON w.user_id = u.id
      WHERE 1=1
    `;

    const params = [];

    if (status) {
      query += ' AND w.status = ?';
      params.push(status);
    }

    query += ' ORDER BY w.requested_at DESC LIMIT ? OFFSET ?';
    params.push(parseInt(limit), parseInt(offset));

    const [withdrawals] = await promisePool.query(query, params);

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
 * Aprobar solicitud de retiro
 * PUT /api/admin/withdrawals/:id/approve
 */
const approveWithdrawal = async (req, res) => {
  const connection = await promisePool.getConnection();
  
  try {
    await connection.beginTransaction();

    const { id } = req.params;

    // Obtener solicitud
    const [requests] = await connection.query(
      'SELECT * FROM withdrawal_requests WHERE id = ?',
      [id]
    );

    if (requests.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        success: false,
        message: 'Solicitud no encontrada'
      });
    }

    const request = requests[0];

    if (request.status !== 'pending') {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: 'La solicitud ya fue procesada'
      });
    }

    // Verificar saldo disponible
    const [wallet] = await connection.query(
      'SELECT available_balance FROM wallets WHERE user_id = ?',
      [request.user_id]
    );

    if (wallet[0].available_balance < request.amount) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: 'Saldo insuficiente'
      });
    }

    // Actualizar estado de solicitud
    await connection.query(
      'UPDATE withdrawal_requests SET status = ? WHERE id = ?',
      ['approved', id]
    );

    await connection.commit();

    res.json({
      success: true,
      message: 'Solicitud aprobada exitosamente'
    });

  } catch (error) {
    await connection.rollback();
    console.error('Error aprobando retiro:', error);
    res.status(500).json({
      success: false,
      message: 'Error aprobando retiro',
      error: error.message
    });
  } finally {
    connection.release();
  }
};

/**
 * Marcar retiro como pagado
 * PUT /api/admin/withdrawals/:id/paid
 */
const markWithdrawalAsPaid = async (req, res) => {
  const connection = await promisePool.getConnection();
  
  try {
    await connection.beginTransaction();

    const { id } = req.params;

    // Obtener solicitud
    const [requests] = await connection.query(
      'SELECT * FROM withdrawal_requests WHERE id = ?',
      [id]
    );

    if (requests.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        success: false,
        message: 'Solicitud no encontrada'
      });
    }

    const request = requests[0];

    if (request.status === 'paid') {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: 'La solicitud ya fue marcada como pagada'
      });
    }

    // Actualizar wallet
    await connection.query(
      `UPDATE wallets 
       SET available_balance = available_balance - ?,
           paid_balance = paid_balance + ?
       WHERE user_id = ?`,
      [request.amount, request.amount, request.user_id]
    );

    // Actualizar comisiones relacionadas
    await connection.query(
      `UPDATE commissions 
       SET status = 'paid' 
       WHERE affiliate_user_id = ? AND status = 'pending' 
       LIMIT ?`,
      [request.user_id, Math.ceil(request.amount / 1000)]
    );

    // Actualizar estado de solicitud
    await connection.query(
      'UPDATE withdrawal_requests SET status = ?, processed_at = NOW() WHERE id = ?',
      ['paid', id]
    );

    await connection.commit();

    res.json({
      success: true,
      message: 'Retiro marcado como pagado exitosamente'
    });

  } catch (error) {
    await connection.rollback();
    console.error('Error marcando retiro como pagado:', error);
    res.status(500).json({
      success: false,
      message: 'Error marcando retiro como pagado',
      error: error.message
    });
  } finally {
    connection.release();
  }
};

/**
 * REPORTES
 */

/**
 * Reporte de ventas por día/mes
 * GET /api/admin/reports/sales
 */
const getSalesReport = async (req, res) => {
  try {
    const { startDate, endDate, groupBy = 'day' } = req.query;

    let dateFormat;
    switch (groupBy) {
      case 'month':
        dateFormat = '%Y-%m';
        break;
      case 'week':
        dateFormat = '%Y-%u';
        break;
      default:
        dateFormat = '%Y-%m-%d';
    }

    let query = `
      SELECT 
        DATE_FORMAT(sale_date, ?) as period,
        COUNT(*) as total_sales,
        SUM(quantity) as total_trays,
        SUM(total_amount) as total_amount
      FROM sales
      WHERE 1=1
    `;

    const params = [dateFormat];

    if (startDate) {
      query += ' AND DATE(sale_date) >= ?';
      params.push(startDate);
    }

    if (endDate) {
      query += ' AND DATE(sale_date) <= ?';
      params.push(endDate);
    }

    query += ' GROUP BY period ORDER BY period DESC';

    const [report] = await promisePool.query(query, params);

    res.json({
      success: true,
      data: report
    });

  } catch (error) {
    console.error('Error generando reporte de ventas:', error);
    res.status(500).json({
      success: false,
      message: 'Error generando reporte',
      error: error.message
    });
  }
};

/**
 * Reporte de ventas por vendedor
 * GET /api/admin/reports/sellers
 */
const getSellersReport = async (req, res) => {
  try {
    const { startDate, endDate } = req.query;

    let query = `
      SELECT 
        u.id,
        u.name,
        u.phone,
        s.zone,
        COUNT(sa.id) as total_sales,
        SUM(sa.quantity) as total_trays,
        SUM(sa.total_amount) as total_amount,
        COALESCE(SUM(c.amount), 0) as total_commissions
      FROM users u
      JOIN sellers s ON u.id = s.user_id
      LEFT JOIN sales sa ON u.id = sa.seller_user_id
      LEFT JOIN commissions c ON u.id = c.affiliate_user_id AND c.level = 0
      WHERE u.role = 'seller'
    `;

    const params = [];

    if (startDate) {
      query += ' AND DATE(sa.sale_date) >= ?';
      params.push(startDate);
    }

    if (endDate) {
      query += ' AND DATE(sa.sale_date) <= ?';
      params.push(endDate);
    }

    query += ' GROUP BY u.id ORDER BY total_amount DESC';

    const [report] = await promisePool.query(query, params);

    res.json({
      success: true,
      data: report
    });

  } catch (error) {
    console.error('Error generando reporte de vendedores:', error);
    res.status(500).json({
      success: false,
      message: 'Error generando reporte',
      error: error.message
    });
  }
};

/**
 * Top afiliados por comisiones
 * GET /api/admin/reports/top-affiliates
 */
const getTopAffiliatesReport = async (req, res) => {
  try {
    const { limit = 20, startDate, endDate } = req.query;

    let query = `
      SELECT 
        u.id,
        u.name,
        u.phone,
        u.referral_code,
        COUNT(DISTINCT c.id) as total_commissions_count,
        SUM(c.amount) as total_earned,
        w.available_balance,
        w.paid_balance,
        (SELECT COUNT(*) FROM users WHERE referred_by_id = u.id) as total_referrals
      FROM users u
      JOIN commissions c ON u.id = c.affiliate_user_id
      JOIN wallets w ON u.id = w.user_id
      WHERE u.role = 'affiliate'
    `;

    const params = [];

    if (startDate) {
      query += ' AND DATE(c.created_at) >= ?';
      params.push(startDate);
    }

    if (endDate) {
      query += ' AND DATE(c.created_at) <= ?';
      params.push(endDate);
    }

    query += ' GROUP BY u.id ORDER BY total_earned DESC LIMIT ?';
    params.push(parseInt(limit));

    const [report] = await promisePool.query(query, params);

    res.json({
      success: true,
      data: report
    });

  } catch (error) {
    console.error('Error generando reporte de top afiliados:', error);
    res.status(500).json({
      success: false,
      message: 'Error generando reporte',
      error: error.message
    });
  }
};

/**
 * Reporte de comisiones totales
 * GET /api/admin/reports/commissions
 */
const getCommissionsReport = async (req, res) => {
  try {
    const { startDate, endDate } = req.query;

    let query = `
      SELECT 
        c.status,
        c.level,
        COUNT(*) as count,
        SUM(c.amount) as total_amount
      FROM commissions c
      WHERE 1=1
    `;

    const params = [];

    if (startDate) {
      query += ' AND DATE(c.created_at) >= ?';
      params.push(startDate);
    }

    if (endDate) {
      query += ' AND DATE(c.created_at) <= ?';
      params.push(endDate);
    }

    query += ' GROUP BY c.status, c.level ORDER BY c.level, c.status';

    const [report] = await promisePool.query(query, params);

    res.json({
      success: true,
      data: report
    });

  } catch (error) {
    console.error('Error generando reporte de comisiones:', error);
    res.status(500).json({
      success: false,
      message: 'Error generando reporte',
      error: error.message
    });
  }
};

module.exports = {
  getWallets,
  adjustWallet,
  getWithdrawals,
  approveWithdrawal,
  markWithdrawalAsPaid,
  getSalesReport,
  getSellersReport,
  getTopAffiliatesReport,
  getCommissionsReport
};
