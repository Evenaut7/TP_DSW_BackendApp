import dotenv from 'dotenv';

dotenv.config();

const isProd = process.env.NODE_ENV === 'production';

const requiredEnvVars = ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'];

if (isProd) {
  requiredEnvVars.push('CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET');
}

const missingEnvVars = requiredEnvVars.filter((envVar) => !process.env[envVar]);

if (missingEnvVars.length > 0) {
  throw new Error(
    `Variables de entorno faltantes: ${missingEnvVars.join(', ')}\n` +
      `Asegúrate de crear un archivo .env con estas variables.`
  );
}

export const config = {
  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET as string,
    refreshSecret: process.env.JWT_REFRESH_SECRET as string,
    saltRounds: parseInt(process.env.SALT_ROUNDS || '10', 10),
  },
  server: {
    port: process.env.PORT || 3000,
    nodeEnv: process.env.NODE_ENV || 'development',
  },
  cors: {
    origin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  },
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
    apiKey: process.env.CLOUDINARY_API_KEY || '',
    apiSecret: process.env.CLOUDINARY_API_SECRET || '',
  },
  storage: {
    backendUrl: process.env.BACKEND_URL || 'http://localhost:3000',
  },
  // Optional: while neither Brevo nor SMTP is fully set, no email is sent.
  mail: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT) || 0,
    user: process.env.SMTP_USER || '',
    password: process.env.SMTP_PASSWORD || '',
    from: process.env.SMTP_FROM || '',
    // Preferred over SMTP when set: Railway blocks outbound SMTP on its free and Hobby plans.
    brevoApiKey: process.env.BREVO_API_KEY || '',
    brevoSender: process.env.BREVO_SENDER || '',
  },
};

export default config;
