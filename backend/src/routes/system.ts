import { Hono } from 'hono';
import { getSystemStats } from '../system.js';

export const systemRoutes = new Hono();

systemRoutes.get('/', (c) => {
  return c.json(getSystemStats());
});
