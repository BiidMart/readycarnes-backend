const { promisePool } = require('../config/database');
const { calculateCommissions, isAutoReferral } = require('./helpers');

/**
 * Motor de Comisiones ReadyCarnes
 * Calcula y registra comisiones multinivel (3 niveles)
 * basado en compras reales
 */

/**
 * Procesar comisiones de una venta
 * @param {number} saleId - ID de la venta
 * @param {number} totalAmount - Monto total de la venta
 * @param {number} buyerId - ID del comprador
 * @param {string} referralCodeUsed - Código de referido usado
 * @param {number} fundPercentage - Porcentaje del fondo de referidos
 */
const processSaleCommissions = async (saleId, totalAmount, buyerId, referralCodeUsed, fundPercentage) => {
  try {
    // Si no hay código de referido, no hay comisiones
    if (!referralCodeUsed) {
      console.log('No se usó código de referido, sin comisiones');
      return {
        success: true,
        commissionsGenerated: 0,
        totalCommissionAmount: 0
      };
    }

    // Obtener configuración de porcentajes por nivel
    const [config] = await promisePool.query(
      `SELECT config_key, config_value FROM system_config 
       WHERE config_key IN ('level_1_percentage', 'level_2_percentage', 'level_3_percentage')`
    );

    const levelPercentages = {
      level1: parseFloat(config.find(c => c.config_key === 'level_1_percentage')?.config_value || 50),
      level2: parseFloat(config.find(c => c.config_key === 'level_2_percentage')?.config_value || 30),
      level3: parseFloat(config.find(c => c.config_key === 'level_3_percentage')?.config_value || 20)
    };

    // Calcular montos de comisiones
    const commissions = calculateCommissions(totalAmount, fundPercentage, levelPercentages);

    let commissionsGenerated = 0;
    let totalCommissionAmount = 0;

    // NIVEL 1: Buscar afiliado dueño del código
    const [level1Users] = await promisePool.query(
      'SELECT id, referred_by_id FROM users WHERE referral_code = ? AND status = ?',
      [referralCodeUsed, 'active']
    );

    if (level1Users.length === 0) {
      console.log('Código de referido no encontrado o usuario inactivo');
      return {
        success: true,
        commissionsGenerated: 0,
        totalCommissionAmount: 0
      };
    }

    const level1User = level1Users[0];

    // Validar anti-autoreferido
    if (isAutoReferral(buyerId, level1User.id)) {
      console.log('Autoreferido detectado, sin comisiones');
      return {
        success: true,
        commissionsGenerated: 0,
        totalCommissionAmount: 0,
        message: 'Autoreferido no permitido'
      };
    }

    // Crear comisión nivel 1
    await promisePool.query(
      `INSERT INTO commissions (sale_id, affiliate_user_id, level, amount, status)
       VALUES (?, ?, ?, ?, ?)`,
      [saleId, level1User.id, 1, commissions.level1, 'pending']
    );

    // Actualizar wallet nivel 1
    await promisePool.query(
      `UPDATE wallets 
       SET available_balance = available_balance + ?,
           historical_balance = historical_balance + ?
       WHERE user_id = ?`,
      [commissions.level1, commissions.level1, level1User.id]
    );

    commissionsGenerated++;
    totalCommissionAmount += commissions.level1;

    console.log(`✅ Comisión nivel 1: $${commissions.level1} para usuario ${level1User.id}`);

    // NIVEL 2: Buscar quien refirió al nivel 1
    if (level1User.referred_by_id) {
      const [level2Users] = await promisePool.query(
        'SELECT id, referred_by_id FROM users WHERE id = ? AND status = ?',
        [level1User.referred_by_id, 'active']
      );

      if (level2Users.length > 0) {
        const level2User = level2Users[0];

        // Crear comisión nivel 2
        await promisePool.query(
          `INSERT INTO commissions (sale_id, affiliate_user_id, level, amount, status)
           VALUES (?, ?, ?, ?, ?)`,
          [saleId, level2User.id, 2, commissions.level2, 'pending']
        );

        // Actualizar wallet nivel 2
        await promisePool.query(
          `UPDATE wallets 
           SET available_balance = available_balance + ?,
               historical_balance = historical_balance + ?
           WHERE user_id = ?`,
          [commissions.level2, commissions.level2, level2User.id]
        );

        commissionsGenerated++;
        totalCommissionAmount += commissions.level2;

        console.log(`✅ Comisión nivel 2: $${commissions.level2} para usuario ${level2User.id}`);

        // NIVEL 3: Buscar quien refirió al nivel 2
        if (level2User.referred_by_id) {
          const [level3Users] = await promisePool.query(
            'SELECT id FROM users WHERE id = ? AND status = ?',
            [level2User.referred_by_id, 'active']
          );

          if (level3Users.length > 0) {
            const level3User = level3Users[0];

            // Crear comisión nivel 3
            await promisePool.query(
              `INSERT INTO commissions (sale_id, affiliate_user_id, level, amount, status)
               VALUES (?, ?, ?, ?, ?)`,
              [saleId, level3User.id, 3, commissions.level3, 'pending']
            );

            // Actualizar wallet nivel 3
            await promisePool.query(
              `UPDATE wallets 
               SET available_balance = available_balance + ?,
                   historical_balance = historical_balance + ?
               WHERE user_id = ?`,
              [commissions.level3, commissions.level3, level3User.id]
            );

            commissionsGenerated++;
            totalCommissionAmount += commissions.level3;

            console.log(`✅ Comisión nivel 3: $${commissions.level3} para usuario ${level3User.id}`);
          }
        }
      }
    }

    return {
      success: true,
      commissionsGenerated,
      totalCommissionAmount,
      details: {
        level1: commissions.level1,
        level2: commissions.level2,
        level3: commissions.level3
      }
    };

  } catch (error) {
    console.error('Error procesando comisiones:', error);
    throw error;
  }
};

/**
 * Procesar comisión del vendedor
 * @param {number} saleId - ID de la venta
 * @param {number} sellerId - ID del vendedor
 * @param {number} totalAmount - Monto total de la venta
 * @param {number} commissionPercentage - Porcentaje de comisión del vendedor
 */
const processSellerCommission = async (saleId, sellerId, totalAmount, commissionPercentage) => {
  try {
    const commissionAmount = parseFloat((totalAmount * (commissionPercentage / 100)).toFixed(2));

    // Crear comisión del vendedor (nivel 0 o especial)
    await promisePool.query(
      `INSERT INTO commissions (sale_id, affiliate_user_id, level, amount, status)
       VALUES (?, ?, ?, ?, ?)`,
      [saleId, sellerId, 0, commissionAmount, 'pending']
    );

    // Actualizar wallet del vendedor
    await promisePool.query(
      `UPDATE wallets 
       SET available_balance = available_balance + ?,
           historical_balance = historical_balance + ?
       WHERE user_id = ?`,
      [commissionAmount, commissionAmount, sellerId]
    );

    console.log(`✅ Comisión vendedor: $${commissionAmount} para usuario ${sellerId}`);

    return {
      success: true,
      commissionAmount
    };

  } catch (error) {
    console.error('Error procesando comisión de vendedor:', error);
    throw error;
  }
};

module.exports = {
  processSaleCommissions,
  processSellerCommission
};
