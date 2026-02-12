const bcrypt = require('bcryptjs');
const { promisePool } = require('../config/database');
const { generateSellerCode, isValidPhone } = require('../utils/helpers');

/**
 * GESTIÓN DE VENDEDORES
 */

/**
 * Obtener lista de vendedores
 * GET /api/admin/sellers
 */
const getSellers = async (req, res) => {
  try {
    const { page = 1, limit = 20, search, status } = req.query;
    const offset = (page - 1) * limit;

    let query = `
      SELECT 
        u.id,
        u.phone,
        u.name,
        u.status,
        u.created_at,
        s.cedula,
        s.photo_url,
        s.zone,
        COALESCE(SUM(sa.total_amount), 0) as total_sold,
        COUNT(sa.id) as total_sales
      FROM users u
      JOIN sellers s ON u.id = s.user_id
      LEFT JOIN sales sa ON u.id = sa.seller_user_id
      WHERE u.role = 'seller'
    `;

    const params = [];

    if (search) {
      query += ' AND (u.name LIKE ? OR u.phone LIKE ? OR s.cedula LIKE ?)';
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }

    if (status) {
      query += ' AND u.status = ?';
      params.push(status);
    }

    query += ' GROUP BY u.id ORDER BY u.created_at DESC LIMIT ? OFFSET ?';
    params.push(parseInt(limit), parseInt(offset));

    const [sellers] = await promisePool.query(query, params);

    // Contar total
    let countQuery = 'SELECT COUNT(*) as total FROM users WHERE role = ?';
    const countParams = ['seller'];

    if (search) {
      countQuery += ' AND id IN (SELECT user_id FROM sellers WHERE cedula LIKE ?)';
      countParams.push(`%${search}%`);
    }

    if (status) {
      countQuery += ' AND status = ?';
      countParams.push(status);
    }

    const [count] = await promisePool.query(countQuery, countParams);

    res.json({
      success: true,
      data: {
        sellers,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total: count[0].total,
          totalPages: Math.ceil(count[0].total / limit)
        }
      }
    });

  } catch (error) {
    console.error('Error obteniendo vendedores:', error);
    res.status(500).json({
      success: false,
      message: 'Error obteniendo vendedores',
      error: error.message
    });
  }
};

/**
 * Crear vendedor
 * POST /api/admin/sellers
 */
const createSeller = async (req, res) => {
  try {
    const { phone, name, password, cedula, zone, photoUrl } = req.body;

    if (!phone || !name || !password || !cedula) {
      return res.status(400).json({
        success: false,
        message: 'Teléfono, nombre, contraseña y cédula son requeridos'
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

    // Verificar cédula
    const [existingCedula] = await promisePool.query(
      'SELECT id FROM sellers WHERE cedula = ?',
      [cedula]
    );

    if (existingCedula.length > 0) {
      return res.status(409).json({
        success: false,
        message: 'Esta cédula ya está registrada'
      });
    }

    // Generar código único
    let referralCode;
    let codeExists = true;
    while (codeExists) {
      referralCode = generateSellerCode();
      const [existing] = await promisePool.query(
        'SELECT id FROM users WHERE referral_code = ?',
        [referralCode]
      );
      codeExists = existing.length > 0;
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    // Crear usuario
    const [userResult] = await promisePool.query(
      `INSERT INTO users (phone, password, name, role, referral_code, status)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [phone, hashedPassword, name, 'seller', referralCode, 'active']
    );

    // Crear registro de vendedor
    await promisePool.query(
      `INSERT INTO sellers (user_id, cedula, photo_url, zone)
       VALUES (?, ?, ?, ?)`,
      [userResult.insertId, cedula, photoUrl || null, zone || null]
    );

    res.status(201).json({
      success: true,
      message: 'Vendedor creado exitosamente',
      data: {
        id: userResult.insertId,
        phone,
        name,
        cedula,
        zone
      }
    });

  } catch (error) {
    console.error('Error creando vendedor:', error);
    res.status(500).json({
      success: false,
      message: 'Error creando vendedor',
      error: error.message
    });
  }
};

/**
 * Actualizar vendedor
 * PUT /api/admin/sellers/:id
 */
const updateSeller = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, phone, cedula, zone, photoUrl, status } = req.body;

    // Actualizar usuario
    const userUpdates = [];
    const userParams = [];

    if (name) {
      userUpdates.push('name = ?');
      userParams.push(name);
    }

    if (phone) {
      if (!isValidPhone(phone)) {
        return res.status(400).json({
          success: false,
          message: 'Formato de teléfono inválido'
        });
      }
      userUpdates.push('phone = ?');
      userParams.push(phone);
    }

    if (status) {
      userUpdates.push('status = ?');
      userParams.push(status);
    }

    if (userUpdates.length > 0) {
      userParams.push(id);
      await promisePool.query(
        `UPDATE users SET ${userUpdates.join(', ')} WHERE id = ? AND role = 'seller'`,
        userParams
      );
    }

    // Actualizar sellers
    const sellerUpdates = [];
    const sellerParams = [];

    if (cedula) {
      sellerUpdates.push('cedula = ?');
      sellerParams.push(cedula);
    }

    if (zone !== undefined) {
      sellerUpdates.push('zone = ?');
      sellerParams.push(zone);
    }

    if (photoUrl !== undefined) {
      sellerUpdates.push('photo_url = ?');
      sellerParams.push(photoUrl);
    }

    if (sellerUpdates.length > 0) {
      sellerParams.push(id);
      await promisePool.query(
        `UPDATE sellers SET ${sellerUpdates.join(', ')} WHERE user_id = ?`,
        sellerParams
      );
    }

    res.json({
      success: true,
      message: 'Vendedor actualizado exitosamente'
    });

  } catch (error) {
    console.error('Error actualizando vendedor:', error);
    res.status(500).json({
      success: false,
      message: 'Error actualizando vendedor',
      error: error.message
    });
  }
};

/**
 * Obtener ventas de un vendedor
 * GET /api/admin/sellers/:id/sales
 */
const getSellerSales = async (req, res) => {
  try {
    const { id } = req.params;

    const [sales] = await promisePool.query(
      `SELECT 
        s.id,
        s.sale_date,
        p.name as product_name,
        s.quantity,
        s.total_amount,
        buyer.name as buyer_name,
        s.referral_code_used
       FROM sales s
       JOIN products p ON s.product_id = p.id
       JOIN users buyer ON s.buyer_user_id = buyer.id
       WHERE s.seller_user_id = ?
       ORDER BY s.sale_date DESC`,
      [id]
    );

    res.json({
      success: true,
      data: sales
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
 * GESTIÓN DE PRODUCTOS
 */

/**
 * Obtener productos
 * GET /api/admin/products
 */
const getProducts = async (req, res) => {
  try {
    const [products] = await promisePool.query(
      'SELECT * FROM products ORDER BY created_at DESC'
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

/**
 * Crear producto
 * POST /api/admin/products
 */
const createProduct = async (req, res) => {
  try {
    const { name, basePrice, referralFundPercentage, sellerCommissionPercentage } = req.body;

    if (!name || !basePrice) {
      return res.status(400).json({
        success: false,
        message: 'Nombre y precio base son requeridos'
      });
    }

    const [result] = await promisePool.query(
      `INSERT INTO products (name, base_price, referral_fund_percentage, seller_commission_percentage, status)
       VALUES (?, ?, ?, ?, ?)`,
      [
        name,
        basePrice,
        referralFundPercentage || 10.00,
        sellerCommissionPercentage || 5.00,
        'active'
      ]
    );

    res.status(201).json({
      success: true,
      message: 'Producto creado exitosamente',
      data: {
        id: result.insertId,
        name,
        basePrice
      }
    });

  } catch (error) {
    console.error('Error creando producto:', error);
    res.status(500).json({
      success: false,
      message: 'Error creando producto',
      error: error.message
    });
  }
};

/**
 * Actualizar producto
 * PUT /api/admin/products/:id
 */
const updateProduct = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, basePrice, referralFundPercentage, sellerCommissionPercentage, status } = req.body;

    const updates = [];
    const params = [];

    if (name) {
      updates.push('name = ?');
      params.push(name);
    }

    if (basePrice) {
      updates.push('base_price = ?');
      params.push(basePrice);
    }

    if (referralFundPercentage !== undefined) {
      updates.push('referral_fund_percentage = ?');
      params.push(referralFundPercentage);
    }

    if (sellerCommissionPercentage !== undefined) {
      updates.push('seller_commission_percentage = ?');
      params.push(sellerCommissionPercentage);
    }

    if (status) {
      updates.push('status = ?');
      params.push(status);
    }

    if (updates.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Debe proporcionar al menos un campo para actualizar'
      });
    }

    params.push(id);

    await promisePool.query(
      `UPDATE products SET ${updates.join(', ')} WHERE id = ?`,
      params
    );

    res.json({
      success: true,
      message: 'Producto actualizado exitosamente'
    });

  } catch (error) {
    console.error('Error actualizando producto:', error);
    res.status(500).json({
      success: false,
      message: 'Error actualizando producto',
      error: error.message
    });
  }
};

/**
 * GESTIÓN DE VENTAS
 */

/**
 * Obtener ventas
 * GET /api/admin/sales
 */
const getSales = async (req, res) => {
  try {
    const { page = 1, limit = 50, startDate, endDate, sellerId, productId } = req.query;
    const offset = (page - 1) * limit;

    let query = `
      SELECT 
        s.id,
        s.sale_date,
        p.name as product_name,
        s.quantity,
        s.total_amount,
        buyer.name as buyer_name,
        buyer.phone as buyer_phone,
        s.referral_code_used,
        seller.name as seller_name
      FROM sales s
      JOIN products p ON s.product_id = p.id
      JOIN users buyer ON s.buyer_user_id = buyer.id
      JOIN users seller ON s.seller_user_id = seller.id
      WHERE 1=1
    `;

    const params = [];

    if (startDate) {
      query += ' AND DATE(s.sale_date) >= ?';
      params.push(startDate);
    }

    if (endDate) {
      query += ' AND DATE(s.sale_date) <= ?';
      params.push(endDate);
    }

    if (sellerId) {
      query += ' AND s.seller_user_id = ?';
      params.push(sellerId);
    }

    if (productId) {
      query += ' AND s.product_id = ?';
      params.push(productId);
    }

    query += ' ORDER BY s.sale_date DESC LIMIT ? OFFSET ?';
    params.push(parseInt(limit), parseInt(offset));

    const [sales] = await promisePool.query(query, params);

    res.json({
      success: true,
      data: sales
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
 * GESTIÓN DE CONFIGURACIÓN
 */

/**
 * Obtener configuración del sistema
 * GET /api/admin/config
 */
const getConfig = async (req, res) => {
  try {
    const [config] = await promisePool.query(
      'SELECT config_key, config_value FROM system_config'
    );

    const configObj = {};
    config.forEach(item => {
      configObj[item.config_key] = item.config_value;
    });

    res.json({
      success: true,
      data: configObj
    });

  } catch (error) {
    console.error('Error obteniendo configuración:', error);
    res.status(500).json({
      success: false,
      message: 'Error obteniendo configuración',
      error: error.message
    });
  }
};

/**
 * Actualizar configuración
 * PUT /api/admin/config
 */
const updateConfig = async (req, res) => {
  try {
    const updates = req.body;

    for (const [key, value] of Object.entries(updates)) {
      await promisePool.query(
        'UPDATE system_config SET config_value = ? WHERE config_key = ?',
        [value, key]
      );
    }

    res.json({
      success: true,
      message: 'Configuración actualizada exitosamente'
    });

  } catch (error) {
    console.error('Error actualizando configuración:', error);
    res.status(500).json({
      success: false,
      message: 'Error actualizando configuración',
      error: error.message
    });
  }
};

module.exports = {
  getSellers,
  createSeller,
  updateSeller,
  getSellerSales,
  getProducts,
  createProduct,
  updateProduct,
  getSales,
  getConfig,
  updateConfig
};
