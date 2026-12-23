import { Hono } from 'hono';
import { serverManager } from '../serverManager.js';
import {
  getDeviceSpecs,
  getSystemStats,
  getTelemetryHistory,
} from '../system.js';

export const systemRoutes = new Hono();

systemRoutes.get('/', (c) => {
  return c.json(getSystemStats());
});

systemRoutes.get('/telemetry', (c) => {
  return c.json({
    specs: getDeviceSpecs(),
    stats: getSystemStats(),
    history: getTelemetryHistory(),
    tps: serverManager.getAllTpsHistories(),
  });
});
