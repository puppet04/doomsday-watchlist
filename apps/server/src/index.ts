import { buildServer } from './app.js';

async function main(): Promise<void> {
  const { app, config } = await buildServer();

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info(`Recebido ${signal} — encerrando servidor com segurança...`);
    try {
      await app.close();
      process.exit(0);
    } catch (err) {
      app.log.error(err, 'Erro ao encerrar servidor');
      process.exit(1);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ port: config.port, host: config.host });
  if (config.ephemeralWarning) {
    app.log.warn(
      'Aviso: executando no Render sem TURSO_DATABASE_URL configurado (armazenamento temporário). Configure Turso para persistência zero-reset.'
    );
  }
}

main().catch((err) => {
  console.error('Falha ao iniciar servidor:', err);
  process.exit(1);
});
