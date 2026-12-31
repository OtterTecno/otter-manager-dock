// ESM
import fs from 'node:fs';
import path from 'node:path';
import { buildTarGz } from '../services/tar-gz.util.js';
import { fetchDockerContainers } from '../services/docker-client.service.js';

function getYesterdayDateStr() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function createLogController({ healthLogService, loggers = [] }) {
  return {
    async listHealthLogs(request, reply) {
      const { hostId, limit } = request.query;
      const entries = healthLogService.readLogs({ hostId, limit });
      const retentionDays = healthLogService.getRetentionDays();
      return reply.code(200).send({
        data: entries,
        retentionDays
      });
    },

    async listFiles(_request, reply) {
      const allFiles = loggers
        .flatMap((logger) => logger.listFiles())
        .sort((a, b) => b.date.localeCompare(a.date) || a.type.localeCompare(b.type));
      const retentionDays = healthLogService.getRetentionDays();
      return reply.code(200).send({
        data: allFiles,
        retentionDays
      });
    },

    async readFile(request, reply) {
      const { fileName } = request.params;
      const { limit } = request.query;

      for (const logger of loggers) {
        const entries = logger.readFile(fileName, { limit });
        if (entries !== null) {
          return reply.code(200).send({
            fileName,
            data: entries
          });
        }
      }

      return reply.code(404).send({ error: 'Archivo de log no encontrado' });
    },

    async downloadFile(request, reply) {
      if (request.user?.role !== 'admin' && request.user?.role !== 'auditor') {
        return reply.code(403).send({ error: 'Sin permisos para descargar logs' });
      }
      const { fileName } = request.params;
      const safeName = path.basename(fileName);
      let fullPath = '';
      for (const logger of loggers) {
        const candidate = path.join(logger.logDir, safeName);
        if (candidate.startsWith(logger.logDir) && fs.existsSync(candidate)) {
          fullPath = candidate;
          break;
        }
      }

      if (!fullPath) {
        return reply.code(404).send({ error: 'Archivo de log no encontrado' });
      }

      const content = fs.readFileSync(fullPath);
      const isAlreadyTarGz = safeName.endsWith('.tar.gz');
      const archive = isAlreadyTarGz ? content : buildTarGz([{ name: safeName, content }]);
      const tarName = isAlreadyTarGz ? safeName : `${safeName}.tar.gz`;

      request.server.auditLogService?.writeAudit({
        level: 'info',
        action: 'LOG_DOWNLOAD',
        user: request.user?.email,
        ip: request.ip,
        message: `Descarga de log comprimido: ${tarName}`
      });

      return reply
        .header('Content-Type', 'application/gzip')
        .header('Content-Disposition', `attachment; filename="${tarName}"`)
        .code(200)
        .send(archive);
    },

    async downloadPreviousDay(request, reply) {
      if (request.user?.role !== 'admin' && request.user?.role !== 'auditor') {
        return reply.code(403).send({ error: 'Sin permisos para descargar logs' });
      }
      const yesterday = getYesterdayDateStr();
      const logDir = healthLogService.logDir;
      const matching = loggers
        .flatMap((logger) => logger.listFiles())
        .filter((f) => f.date === yesterday);

      if (matching.length === 0) {
        return reply
          .code(404)
          .send({ error: `No existen archivos de log para el día anterior (${yesterday})` });
      }

      const files = [];
      for (const item of matching) {
        const safeName = path.basename(item.fileName);
        const fullPath = path.join(logDir, safeName);
        if (fullPath.startsWith(logDir) && fs.existsSync(fullPath)) {
          files.push({ name: safeName, content: fs.readFileSync(fullPath) });
        }
      }

      if (files.length === 0) {
        return reply
          .code(404)
          .send({ error: `No existen archivos de log para el día anterior (${yesterday})` });
      }

      const archive = buildTarGz(files);
      const tarName = `otter-logs-${yesterday}.tar.gz`;

      request.server.auditLogService?.writeAudit({
        level: 'info',
        action: 'LOG_DOWNLOAD_PREVIOUS_DAY',
        user: request.user?.email,
        ip: request.ip,
        message: `Descarga de logs del día anterior (${yesterday}): ${files.length} archivo(s) en ${tarName}`
      });

      return reply
        .header('Content-Type', 'application/gzip')
        .header('Content-Disposition', `attachment; filename="${tarName}"`)
        .code(200)
        .send(archive);
    },

    async updateSettings(request, reply) {
      const retentionDays = healthLogService.setRetentionDays(request.body.retentionDays);
      for (const logger of loggers) {
        logger.pruneOldLogs();
      }
      request.server.auditLogService?.writeAudit({
        level: 'info',
        action: 'CONFIG_LOG_RETENTION',
        user: request.user?.email,
        ip: request.ip,
        message: `Retención de logs actualizada a ${retentionDays} días`
      });
      return reply.code(200).send({
        data: { retentionDays }
      });
    },

    async getStatsTolerance(_request, reply) {
      const statsLogger = loggers.find((l) => typeof l.getTolerances === 'function');
      const data = statsLogger
        ? statsLogger.getTolerances()
        : { cpuPercent: 5, memoryMb: 10, networkKb: 100 };
      return reply.code(200).send({ data });
    },

    async getLogChannels(request, reply) {
      const settings = request.server.settingsRepository;
      const data = {
        app: settings?.get('log_enabled_app', 'false') === 'true',
        docker: settings?.get('log_enabled_docker', 'false') === 'true',
        health: settings?.get('log_enabled_health', 'false') === 'true',
        cron: settings?.get('log_enabled_cron', 'false') === 'true'
      };
      return reply.code(200).send({ data });
    },

    async updateLogChannels(request, reply) {
      const settings = request.server.settingsRepository;
      const body = request.body || {};
      for (const ch of ['app', 'docker', 'health', 'cron']) {
        if (typeof body[ch] === 'boolean') {
          settings?.set(`log_enabled_${ch}`, body[ch] ? 'true' : 'false');
        }
      }
      const data = {
        app: settings?.get('log_enabled_app', 'false') === 'true',
        docker: settings?.get('log_enabled_docker', 'false') === 'true',
        health: settings?.get('log_enabled_health', 'false') === 'true',
        cron: settings?.get('log_enabled_cron', 'false') === 'true'
      };
      return reply.code(200).send({ data });
    },

    async updateStatsTolerance(request, reply) {
      const statsLogger = loggers.find((l) => typeof l.setTolerances === 'function');
      const data = statsLogger
        ? statsLogger.setTolerances(request.body || {})
        : { cpuPercent: 5, memoryMb: 10, networkKb: 100 };
      request.server.auditLogService?.writeAudit({
        level: 'info',
        action: 'CONFIG_STATS_TOLERANCE',
        user: request.user?.email,
        ip: request.ip,
        message: `Tolerancias docker stats actualizadas: CPU >= ${data.cpuPercent}%, RAM >= ${data.memoryMb} MB, Red >= ${data.networkKb} KB`
      });
      return reply.code(200).send({ data });
    },

    async listNativeCursors(request, reply) {
      const nativeLogger = loggers.find((l) => typeof l.listCursors === 'function');
      // Always verify against existing Docker containers so deleted containers don't block 100% completion
      if (nativeLogger && typeof nativeLogger.pruneRemovedContainers === 'function') {
        try {
          const hosts = await request.server.hostRepository?.findAll();
          const connected = (hosts || []).filter((h) => h.status === 'connected');
          if (connected.length > 0) {
            const activeNames = new Set();
            let queried = false;
            for (const host of connected) {
              const list = await fetchDockerContainers(host);
              queried = true;
              for (const c of list) activeNames.add(c.name);
            }
            if (queried) {
              nativeLogger.pruneRemovedContainers(activeNames);
            }
          }
        } catch {
          // Non-fatal: fall back to current SQLite cursors
        }
      }
      const data = nativeLogger ? nativeLogger.listCursors() : [];
      const retentionMode = nativeLogger ? nativeLogger.getRetentionMode() : 'unlimited';
      const historicalComplete = nativeLogger ? nativeLogger.isHistoricalComplete() : false;
      const startFromUnix = nativeLogger ? nativeLogger.getStartFromUnix() : 0;
      const startFromDate =
        startFromUnix > 0 ? new Date(startFromUnix * 1000).toISOString().slice(0, 10) : '';
      return reply.code(200).send({ data, retentionMode, historicalComplete, startFromDate });
    },

    async resetNativeCursors(request, reply) {
      const fromDate = request.body?.fromDate || '';
      const nativeLogger = loggers.find((l) => typeof l.resetCursors === 'function');
      if (nativeLogger) {
        nativeLogger.resetCursors(fromDate);
      }
      request.server.auditLogService?.writeAudit({
        level: 'warn',
        action: 'NATIVE_LOG_CURSORS_RESET',
        user: request.user?.email,
        ip: request.ip,
        message: fromDate
          ? `Cursores de logs nativos reiniciados desde fecha: ${fromDate}`
          : 'Cursores de logs nativos reiniciados para backfill histórico desde creación'
      });
      return reply.code(200).send({ ok: true, fromDate });
    },

    async updateNativeRetention(request, reply) {
      const nativeLogger = loggers.find((l) => typeof l.setRetentionMode === 'function');
      if (!nativeLogger) {
        return reply.code(404).send({ error: 'Servicio de logs nativos no disponible' });
      }
      try {
        const mode = nativeLogger.setRetentionMode(request.body.mode);
        request.server.auditLogService?.writeAudit({
          level: 'info',
          action: 'CONFIG_NATIVE_LOG_RETENTION',
          user: request.user?.email,
          ip: request.ip,
          message: `Modo de retención docker_log_nativo actualizado a: ${mode}`
        });
        return reply.code(200).send({ data: { mode } });
      } catch (err) {
        return reply.code(err.statusCode || 400).send({ error: err.message });
      }
    }
  };
}
