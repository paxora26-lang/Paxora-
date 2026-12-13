import serverless from 'serverless-http';
import { createApiApp } from '../../server/app.ts';

const app = createApiApp({ runtimeLabel: 'netlify-function' });

export const handler = serverless(app);
