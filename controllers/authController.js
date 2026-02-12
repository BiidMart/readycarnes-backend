const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { promisePool } = require('../config/database');
const { generateReferralCode, isValidPhone } = require('../utils/helpers');
require('dotenv').config();

/**
 * Login de usuario
 * POST /api/auth/login
 */
const login = async (req, res) => {
  try {
    const { phone, password } = req.body;

    // Validar campos requeridos
    if (!phone || !password) {
      return res.status(400).json({
        success: false,
        message: 'Teléfono y contraseña son requeridos'
      });
    }

    // Buscar usuario por teléfono
    const [users] = await promisePool.query(
      'SELECT * FROM users WHERE phone = ? AND status = ?',
      [phone, 'active']
    );

    if (users.length === 0) {
      return res.status(401).json({
        success: false,
        message: 'Credenciales inválidas'
      });
    }

    const user = users[0];

    // Verificar contraseña
    const isPasswordValid = await bcrypt.compare(password, user.password);

    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: 'Credenciales inválidas'
      });
    }

    // Generar token JWT
    const token = jwt.sign(
      {
        userId: user.id,
        phone: user.phone,
        role: user.role
      },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
    );

    // Respuesta exitosa
    res.json({
      success: true,
      message: 'Login exitoso',
      data: {
        token,
        user: {
          id: user.id,
          phone: user.phone,
          name: user.name,
          role: user.role,
          referralCode: user.referral_code
        }
      }
    });

  } catch (error) {
    console.error('Error en login:', error);
    res.status(500).json({
      success: false,
      message: 'Error en el servidor',
      error: error.message
    });
  }
};

/**
 * Registro de afiliado
 * POST /api/auth/register
 */
const register = async (req, res) => {
  try {
    const { phone, name, password, referredByCode } = req.body;

    // Validar campos requeridos
    if (!phone || !name || !password) {
      return res.status(400).json({
        success: false,
        message: 'Teléfono, nombre y contraseña son requeridos'
      });
    }

    // Validar formato de teléfono
    if (!isValidPhone(phone)) {
      return res.status(400).json({
        success: false,
        message: 'Formato de teléfono inválido. Debe ser un número colombiano de 10 dígitos'
      });
    }

    // Verificar si el teléfono ya existe
    const [existingUsers] = await promisePool.query(
      'SELECT id FROM users WHERE phone = ?',
      [phone]
    );

    if (existingUsers.length > 0) {
      return res.status(409).json({
        success: false,
        message: 'Este teléfono ya está registrado'
      });
    }

    // Validar código de referido si se proporciona
    let referredById = null;
    if (referredByCode) {
      const [referrer] = await promisePool.query(
        'SELECT id FROM users WHERE referral_code = ? AND status = ?',
        [referredByCode, 'active']
      );

      if (referrer.length === 0) {
        return res.status(404).json({
          success: false,
          message: 'Código de referido no válido'
        });
      }

      referredById = referrer[0].id;
    }

    // Generar código de referido único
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

    // Hash de contraseña
    const hashedPassword = await bcrypt.hash(password, 10);

    // Insertar nuevo usuario
    const [result] = await promisePool.query(
      `INSERT INTO users (phone, password, name, role, referral_code, referred_by_id, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [phone, hashedPassword, name, 'affiliate', referralCode, referredById, 'active']
    );

    // Generar token JWT
    const token = jwt.sign(
      {
        userId: result.insertId,
        phone: phone,
        role: 'affiliate'
      },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
    );

    // Respuesta exitosa
    res.status(201).json({
      success: true,
      message: 'Registro exitoso',
      data: {
        token,
        user: {
          id: result.insertId,
          phone: phone,
          name: name,
          role: 'affiliate',
          referralCode: referralCode
        }
      }
    });

  } catch (error) {
    console.error('Error en registro:', error);
    res.status(500).json({
      success: false,
      message: 'Error en el servidor',
      error: error.message
    });
  }
};

/**
 * Verificar token
 * GET /api/auth/verify
 */
const verifyToken = async (req, res) => {
  try {
    // El middleware authenticateToken ya validó el token
    const userId = req.user.userId;

    // Obtener datos actualizados del usuario
    const [users] = await promisePool.query(
      'SELECT id, phone, name, role, referral_code, status FROM users WHERE id = ?',
      [userId]
    );

    if (users.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Usuario no encontrado'
      });
    }

    const user = users[0];

    if (user.status !== 'active') {
      return res.status(403).json({
        success: false,
        message: 'Usuario bloqueado'
      });
    }

    res.json({
      success: true,
      data: {
        user: {
          id: user.id,
          phone: user.phone,
          name: user.name,
          role: user.role,
          referralCode: user.referral_code
        }
      }
    });

  } catch (error) {
    console.error('Error en verificación:', error);
    res.status(500).json({
      success: false,
      message: 'Error en el servidor',
      error: error.message
    });
  }
};

module.exports = {
  login,
  register,
  verifyToken
};
