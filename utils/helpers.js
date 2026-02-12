/**
 * Generar código de referido único
 * Formato: RC + 6 dígitos aleatorios
 */
const generateReferralCode = () => {
  const prefix = 'RC';
  const randomNum = Math.floor(100000 + Math.random() * 900000);
  return `${prefix}${randomNum}`;
};

/**
 * Generar código de referido para vendedor
 * Formato: SELL + 3 dígitos
 */
const generateSellerCode = () => {
  const prefix = 'SELL';
  const randomNum = Math.floor(100 + Math.random() * 900);
  return `${prefix}${randomNum}`;
};

/**
 * Validar formato de teléfono colombiano
 * @param {string} phone - Número de teléfono
 * @returns {boolean}
 */
const isValidPhone = (phone) => {
  const phoneRegex = /^3[0-9]{9}$/;
  return phoneRegex.test(phone);
};

/**
 * Formatear número a moneda colombiana
 * @param {number} amount
 * @returns {string}
 */
const formatCurrency = (amount) => {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    minimumFractionDigits: 0
  }).format(amount);
};

/**
 * Calcular comisiones por niveles
 * @param {number} totalAmount - Monto total de la venta
 * @param {number} fundPercentage - Porcentaje del fondo de referidos
 * @param {object} levelPercentages - {level1, level2, level3}
 * @returns {object} - {fund, level1, level2, level3}
 */
const calculateCommissions = (totalAmount, fundPercentage, levelPercentages) => {
  const fund = totalAmount * (fundPercentage / 100);
  
  return {
    fund: parseFloat(fund.toFixed(2)),
    level1: parseFloat((fund * (levelPercentages.level1 / 100)).toFixed(2)),
    level2: parseFloat((fund * (levelPercentages.level2 / 100)).toFixed(2)),
    level3: parseFloat((fund * (levelPercentages.level3 / 100)).toFixed(2))
  };
};

/**
 * Validar que no sea autoreferido
 * @param {number} buyerId - ID del comprador
 * @param {number} referrerId - ID del referidor
 * @returns {boolean}
 */
const isAutoReferral = (buyerId, referrerId) => {
  return buyerId === referrerId;
};

/**
 * Obtener fecha actual en formato MySQL
 * @returns {string}
 */
const getMySQLDate = () => {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
};

module.exports = {
  generateReferralCode,
  generateSellerCode,
  isValidPhone,
  formatCurrency,
  calculateCommissions,
  isAutoReferral,
  getMySQLDate
};
