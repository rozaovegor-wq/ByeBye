import { buildApp } from './app.js';
import { config } from './config.js';
import { prisma } from './db.js';
import { startJobs, stopJobs } from './jobs/scheduler.js';

const app = await buildApp();

if (config.ENABLE_JOBS) startJobs(app.log);

await app.listen({ port: config.PORT, host: '0.0.0.0' });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    stopJobs();
    await app.close();
    await prisma.$disconnect();
    process.exit(0);
  });
}
