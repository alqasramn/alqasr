import dotenv from 'dotenv';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const isTest = process.env.NODE_ENV === 'test';

const tidbHost = process.env.TIDB_HOST;
const tidbPort = Number(process.env.TIDB_PORT || 4000);
const tidbUser = process.env.TIDB_USER;
const tidbPassword = process.env.TIDB_PASSWORD;
const tidbDatabase = isTest
  ? process.env.TIDB_TEST_DATABASE || 'al_qasr_test'
  : process.env.TIDB_DATABASE || 'al_qasr';

if (!tidbHost || !tidbUser || tidbPassword === undefined) {
  throw new Error('TIDB_HOST, TIDB_USER, and TIDB_PASSWORD environment variables are required');
}

const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || jwtSecret.length < 16) {
  throw new Error('JWT_SECRET environment variable must be at least 16 characters');
}

export const env = {
  port: Number(process.env.PORT || 5000),
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  isTest,
  tidb: {
    host: tidbHost,
    port: tidbPort,
    user: tidbUser,
    password: tidbPassword,
    database: tidbDatabase,
    sslCaPath: process.env.TIDB_CA_PATH || '',
    sslRejectUnauthorized: process.env.TIDB_SSL_REJECT_UNAUTHORIZED !== 'false',
  },
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  developerSecret:
    process.env.DEVELOPER_SECRET || (isTest ? 'test-developer-secret-al-qasr' : ''),
  vapid: {
    publicKey: process.env.VAPID_PUBLIC_KEY || '',
    privateKey: process.env.VAPID_PRIVATE_KEY || '',
    subject: process.env.VAPID_SUBJECT || 'mailto:developer@alqasr.local',
  },
  uploadDir: process.env.VERCEL
    ? path.join(os.tmpdir(), 'al-qasr-uploads')
    : path.resolve(__dirname, '../../', process.env.UPLOAD_DIR || 'uploads'),
};
