import {
  assertLocalDocker,
  assertLoopbackPorts,
  docker,
  LOCAL_MAIL,
  LOCAL_NET,
  LOCAL_PROJECT,
  supabaseCommand,
} from './local-runtime.mjs';

const bindOption = 'com.docker.network.bridge.host_binding_ipv4';
const exclude = 'realtime,imgproxy,postgres-meta,studio,edge-runtime,logflare,vector,supavisor';
const command = process.argv[2];
let launched = false;
let ready = false;

async function localNetworkIsPresent() {
  const { stdout } = await docker([
    'network',
    'ls',
    '--filter',
    `name=^${LOCAL_NET}$`,
    '--format',
    '{{.Name}}',
  ]);
  return stdout.trim() === LOCAL_NET;
}

async function checkLocalNetwork() {
  const { stdout } = await docker([
    'network',
    'inspect',
    LOCAL_NET,
    '--format',
    `{{.Driver}} {{.EnableIPv6}} {{index .Options "${bindOption}"}}`,
  ]);
  if (stdout.trim() !== 'bridge false 127.0.0.1')
    throw new Error(`Réseau Docker ${LOCAL_NET} incompatible ; aucun démarrage effectué.`);
}

try {
  if (process.platform === 'win32') throw new Error('Utilisez WSL (avec Docker) sous Windows.');
  await assertLocalDocker();
  if (command === 'stop') {
    await supabaseCommand(['stop', '--project-id', LOCAL_PROJECT], 90_000);
    if (await localNetworkIsPresent()) {
      await checkLocalNetwork();
      await docker(['network', 'rm', LOCAL_NET]);
    }
    console.log('Pile de recette arrêtée. Les volumes de développement sont conservés.');
  } else if (command === 'start') {
    const { stdout } = await docker([
      'ps',
      '--filter',
      `name=^/supabase_kong_${LOCAL_PROJECT}$`,
      '--format',
      '{{.Names}}',
    ]);
    if (!stdout.trim()) {
      if (!(await localNetworkIsPresent())) {
        await docker([
          'network',
          'create',
          '--driver',
          'bridge',
          '--opt',
          `${bindOption}=127.0.0.1`,
          LOCAL_NET,
        ]);
      }
      await checkLocalNetwork();
      console.log(
        'Démarrage Supabase sur 127.0.0.1. Le premier téléchargement peut prendre quelques minutes.',
      );
      launched = true;
      await supabaseCommand(['start', '--network-id', LOCAL_NET, '--exclude', exclude], 600_000);
    }
    await assertLoopbackPorts();
    await supabaseCommand(['migration', 'up', '--local'], 90_000);
    ready = true;
    console.log(
      `Supabase local prêt et migrations à jour. Collecteur e-mail : ${LOCAL_MAIL}. Aucune clé affichée.`,
    );
  } else {
    throw new Error('Commande attendue : start ou stop.');
  }
} catch (error) {
  console.error(
    error instanceof Error && !('cmd' in error)
      ? error.message
      : 'Pile locale indisponible. Vérifiez Docker et les ports 55321, 55322 et 55324.',
  );
  process.exitCode = 1;
} finally {
  if (launched && !ready) {
    // Stop only the project started here, retaining its volumes.
    await supabaseCommand(['stop', '--project-id', LOCAL_PROJECT], 90_000).catch(() => {
      console.error('Arrêt automatique non confirmé ; exécutez « npm run supabase:stop ».');
    });
  }
}
