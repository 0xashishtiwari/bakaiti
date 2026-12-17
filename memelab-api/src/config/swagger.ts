import path from 'node:path';
import swaggerJsdoc from 'swagger-jsdoc';

const toPosix = (p: string): string => p.split(path.sep).join('/');

// Route files carry @openapi JSDoc. Support tsx (dev/tests, .ts sources),
// compiled JS (production), resolved both absolutely and relative to cwd
// (swagger-jsdoc's glob handles `**` more reliably with posix separators).
const apis = [
  toPosix(path.join(__dirname, '../modules/**/*.routes.ts')),
  toPosix(path.join(__dirname, '../modules/**/*.routes.js')),
  'src/modules/**/*.routes.ts',
  'dist/modules/**/*.routes.js',
];

const options: swaggerJsdoc.Options = {
  definition: {
    openapi: '3.0.3',
    info: {
      title: 'MemeLab API',
      version: '1.0.0',
      description:
        'MemeLab backend: memes, text posts, likes, comments, templates and trending. ' +
        'Authentication uses an httpOnly cookie (access_token); the frontend must send ' +
        'credentials and use an Origin on the configured allow-list for mutating requests.',
    },
    servers: [{ url: '/' }],
    components: {
      securitySchemes: {
        cookieAuth: { type: 'apiKey', in: 'cookie', name: 'access_token' },
      },
    },
  },
  apis,
};

export function getSwaggerSpec(): Record<string, unknown> {
  return swaggerJsdoc(options) as Record<string, unknown>;
}
