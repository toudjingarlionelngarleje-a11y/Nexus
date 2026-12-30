import { localServices, startLocalApp, LOCAL_SITE } from './local-runtime.mjs';

try {
  const services = await localServices();
  console.log(
    `VendiAI local : ${LOCAL_SITE}. Les e-mails restent dans le collecteur local. IA et paiements désactivés.`,
  );
  const child = startLocalApp(services, 'dev');
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => child.kill(signal));
  child.once('exit', (code) => {
    process.exitCode = code ?? 0;
  });
  child.once('error', () => {
    console.error('Impossible de démarrer Next.js.');
    process.exitCode = 1;
  });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
