// ESM
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { config } from './config/env.js';
import { createDatabase } from './config/database.js';
import { ContainerRepository } from './repositories/container.repository.js';
import { UserRepository } from './repositories/user.repository.js';
import { HostRepository } from './repositories/host.repository.js';
import { JobRepository } from './repositories/job.repository.js';
import { SettingsRepository } from './repositories/settings.repository.js';
import { GroupRepository } from './repositories/group.repository.js';
import { RemoteHostRepository } from './repositories/remote-host.repository.js';
import { SecretRepository } from './repositories/secret.repository.js';
import { StackRepository } from './repositories/stack.repository.js';
import { ContainerService } from './services/container.service.js';
import { AuthService } from './services/auth.service.js';
import { UserService } from './services/user.service.js';
import { HostService } from './services/host.service.js';
import { GroupService } from './services/group.service.js';
import { createCronModule } from './cron/cron.module.js';
import { HealthLogService } from './services/health-log.service.js';
import { CronLogService } from './services/cron-log.service.js';
import { AuditLogService } from './services/audit-log.service.js';
import { DockerLogService } from './services/docker-log.service.js';
import { ContainerStatsLogService } from './services/container-stats-log.service.js';
import { ContainerNativeLogService } from './services/container-native-log.service.js';
import { BackupService } from './services/backup.service.js';
import { SecretVaultService } from './services/secret-vault.service.js';
import { StackService } from './services/stack.service.js';
import { securityPlugin } from './plugins/security.plugin.js';
import { websocketPlugin } from './plugins/websocket.plugin.js';
import { authRoutes } from './routes/auth.routes.js';
import { containerRoutes } from './routes/container.routes.js';
import { userRoutes } from './routes/user.routes.js';
import { hostRoutes } from './routes/host.routes.js';
import { jobRoutes } from './routes/job.routes.js';
import { logRoutes } from './routes/log.routes.js';
import { groupRoutes } from './routes/group.routes.js';
import { remoteHostRoutes } from './routes/remote-host.routes.js';
import { agentRoutes } from './agent/agent.routes.js';
import { backupRoutes } from './routes/backup.routes.js';
import { secretRoutes } from './routes/secret.routes.js';
import { stackRoutes } from './routes/stack.routes.js';
import { GrpcAgentClientPool } from './agent/grpc-agent.client.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, '../../dist');

export async function buildApp() {
  const fastify = Fastify({
    logger: {
      level: config.isProd ? 'info' : 'debug',
      redact: [
        'req.headers.cookie',
        'req.headers.authorization',
        'req.body.password',
        'req.body.value'
      ]
    }
  });

  await fastify.register(cors, {
    origin: config.corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'DELETE']
  });

  await fastify.register(cookie, {
    secret: config.sessionSecret
  });

  await fastify.register(rateLimit, {
    max: 600,
    timeWindow: '1 minute'
  });

  // SQLite database & Repository Pattern wiring
  const db = createDatabase(config.dbPath);
  const containerRepository = new ContainerRepository();
  const hostRepository = new HostRepository(db);
  const jobRepository = new JobRepository(db);
  const settingsRepository = new SettingsRepository(db);
  const groupRepository = new GroupRepository(db);
  const healthLogService = new HealthLogService({
    logDir: config.logDir,
    settingsRepository
  });
  const cronLogService = new CronLogService({
    logDir: config.logDir,
    settingsRepository
  });
  const auditLogService = new AuditLogService({
    logDir: config.logDir,
    settingsRepository
  });
  const dockerLogService = new DockerLogService({
    logDir: config.logDir,
    settingsRepository
  });
  const containerStatsLogService = new ContainerStatsLogService({
    logDir: config.logDir,
    settingsRepository
  });
  const containerNativeLogService = new ContainerNativeLogService({
    logDir: config.logDir,
    db,
    settingsRepository
  });
  const userRepository = new UserRepository({
    db,
    adminEmail: config.adminEmail,
    adminPassword: config.adminPassword,
    isProd: config.isProd
  });

  const allLoggers = [
    healthLogService,
    cronLogService,
    auditLogService,
    dockerLogService,
    containerStatsLogService,
    containerNativeLogService
  ];

  const cronModule = createCronModule({
    jobRepository,
    hostRepository,
    healthLogService,
    cronLogService,
    containerStatsLogService,
    containerNativeLogService,
    loggers: allLoggers,
    logger: fastify.log,
    onHostsChecked: () => fastify.wsHub?.broadcastHostsState()
  });
  const schedulerService = cronModule.scheduler;

  fastify.decorate('containerService', new ContainerService(containerRepository));
  fastify.decorate('authService', new AuthService(userRepository, config.sessionTtlMs));
  fastify.decorate('userService', new UserService(userRepository));
  fastify.decorate('hostService', new HostService(hostRepository, healthLogService));
  fastify.decorate('groupService', new GroupService(groupRepository));
  const grpcAgentClient = new GrpcAgentClientPool();
  fastify.decorate('remoteHostRepository', new RemoteHostRepository(db));
  fastify.decorate('grpcAgentClient', grpcAgentClient);
  fastify.decorate(
    'backupService',
    new BackupService({ db, backupDir: path.resolve(path.dirname(config.dbPath), '../backups') })
  );
  const secretVaultService = new SecretVaultService({
    secretRepository: new SecretRepository(db),
    keyFilePath: path.resolve(path.dirname(config.dbPath), '../vault.key')
  });
  fastify.decorate('secretVaultService', secretVaultService);
  fastify.decorate(
    'stackService',
    new StackService({
      stackRepository: new StackRepository(db),
      hostRepository,
      secretVaultService
    })
  );
  fastify.decorate('settingsRepository', settingsRepository);
  fastify.decorate('schedulerService', schedulerService);
  fastify.decorate('healthLogService', healthLogService);
  fastify.decorate('cronLogService', cronLogService);
  fastify.decorate('auditLogService', auditLogService);
  fastify.decorate('dockerLogService', dockerLogService);
  fastify.decorate('loggers', allLoggers);

  await fastify.register(securityPlugin);
  await fastify.register(websocketPlugin);

  await schedulerService.startAllEnabled();

  fastify.addHook('onClose', async () => {
    schedulerService.stopAll();
    grpcAgentClient.closeAll();
    db.close();
  });

  // Backend API under /api
  fastify.get('/api/health', async () => ({
    status: 'ok',
    service: 'otter-manager-dock',
    fastify: '5.x',
    node: process.version
  }));

  await fastify.register(authRoutes, { prefix: '/api/auth' });
  await fastify.register(hostRoutes, { prefix: '/api/hosts' });
  await fastify.register(containerRoutes, { prefix: '/api/containers' });
  await fastify.register(userRoutes, { prefix: '/api/users' });
  await fastify.register(jobRoutes, { prefix: '/api/jobs' });
  await fastify.register(logRoutes, { prefix: '/api/logs' });
  await fastify.register(groupRoutes, { prefix: '/api/groups' });
  await fastify.register(remoteHostRoutes, { prefix: '/api/remote-hosts' });
  await fastify.register(agentRoutes, { prefix: '/api/agent' });
  await fastify.register(backupRoutes, { prefix: '/api/backups' });
  await fastify.register(secretRoutes, { prefix: '/api/secrets' });
  await fastify.register(stackRoutes, { prefix: '/api/stacks' });

  // Serve compiled Frontend (Tailwind Admin) on the same server & port 4001
  if (fs.existsSync(distDir)) {
    await fastify.register(fastifyStatic, {
      root: distDir,
      prefix: '/'
    });
  }

  fastify.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith('/api')) {
      return reply.code(404).send({ error: 'API route not found' });
    }
    if (fs.existsSync(path.join(distDir, 'index.html'))) {
      return reply.sendFile('index.html');
    }
    return reply.code(404).send({ error: 'Frontend build not found. Run npm run build.' });
  });

  return fastify;
}
