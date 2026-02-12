const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
require('dotenv').config();

const { testConnection } = require('./config/database');

// Importar rutas
const authRoutes = require('./routes/authRoutes');
const adminRoutes = require('./routes/adminRoutes');
const affiliateRoutes = require('./routes/affiliateRoutes');
const sellerRoutes = require('./routes/sellerRoutes');

// Crear aplicación Express
const app = express();

// Middleware
app.use(cors({
  origin: process.env.CORS_ORIGIN || '*',
  credentials: true
}));

app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// Logging middleware
app.use((req, res, next) => {
  console.log(`${new Date().toISOString()} - ${req.method} ${req.path}`);
  next();
});

// Rutas de la API
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/affiliate', affiliateRoutes);
app.use('/api/seller', sellerRoutes);

// Ruta de prueba
app.get('/', (req, res) => {
  res.json({
    success: true,
    message: 'ReadyCarnes API - Sistema de Referidos y Comisiones',
    version: '1.0.0',
    endpoints: {
      auth: '/api/auth',
      admin: '/api/admin',
      affiliate: '/api/affiliate',
      seller: '/api/seller'
    }
  });
});

// Ruta de health check
app.get('/health', async (req, res) => {
  const dbConnected = await testConnection();
  
  res.json({
    success: true,
    status: 'ok',
    database: dbConnected ? 'connected' : 'disconnected',
    timestamp: new Date().toISOString()
  });
});

// Manejo de rutas no encontradas
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: 'Ruta no encontrada'
  });
});

// Manejo de errores global
app.use((err, req, res, next) => {
  console.error('Error:', err);
  
  res.status(err.status || 500).json({
    success: false,
    message: err.message || 'Error interno del servidor',
    error: process.env.NODE_ENV === 'development' ? err.stack : undefined
  });
});

// Puerto del servidor
const PORT = process.env.PORT || 3000;

// Iniciar servidor
const startServer = async () => {
  try {
    // Verificar conexión a base de datos
    const dbConnected = await testConnection();
    
    if (!dbConnected) {
      console.error('❌ No se pudo conectar a la base de datos');
      console.log('⚠️  Asegúrate de que MySQL esté corriendo y las credenciales sean correctas');
      console.log('⚠️  Puedes continuar, pero las peticiones fallarán');
    }

    // Iniciar servidor
    app.listen(PORT, () => {
      console.log('');
      console.log('='.repeat(60));
      console.log('🔥 READYCARNES API SERVER');
      console.log('='.repeat(60));
      console.log(`🚀 Servidor corriendo en puerto ${PORT}`);
      console.log(`📍 URL: http://localhost:${PORT}`);
      console.log(`🌍 Entorno: ${process.env.NODE_ENV || 'development'}`);
      console.log(`💾 Base de datos: ${dbConnected ? '✅ Conectada' : '❌ Desconectada'}`);
      console.log('='.repeat(60));
      console.log('');
      console.log('📚 Endpoints disponibles:');
      console.log('   - POST   /api/auth/login');
      console.log('   - POST   /api/auth/register');
      console.log('   - GET    /api/admin/dashboard');
      console.log('   - GET    /api/affiliate/dashboard');
      console.log('   - GET    /api/seller/dashboard');
      console.log('   - GET    /health');
      console.log('');
      console.log('✨ Presiona Ctrl+C para detener el servidor');
      console.log('='.repeat(60));
      console.log('');
    });

  } catch (error) {
    console.error('❌ Error iniciando servidor:', error);
    process.exit(1);
  }
};

// Iniciar
startServer();

// Manejo de cierre graceful
process.on('SIGTERM', () => {
  console.log('SIGTERM recibido, cerrando servidor...');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('\n\n👋 Servidor detenido');
  process.exit(0);
});

module.exports = app;
