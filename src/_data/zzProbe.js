// Trial branch only, never merged: what page code can reach during the locked build.
const fs = require('node:fs');
const net = require('node:net');
module.exports = async () => {
  const reach = (host, port) => new Promise(done => {
    const s = net.connect({ host, port, timeout: 3000 }, () => { s.destroy(); done(true); });
    s.on('error', () => done(false)); s.on('timeout', () => { s.destroy(); done(false); });
  });
  const status = fs.readFileSync('/proc/self/status', 'utf8');
  const line = name => (new RegExp(`^${name}:\\s*(.*)$`, 'm').exec(status) || [])[1];
  const writable = p => { try { fs.accessSync(p, fs.constants.W_OK); return true; } catch { return false; } };
  const mounts = fs.readFileSync('/proc/self/mountinfo', 'utf8').split('\n').map(l => l.split(' ')[4]).filter(Boolean);
  const out = {
    uid: process.getuid(), capEff: line('CapEff'), noNewPrivs: line('NoNewPrivs'),
    envNames: Object.keys(process.env).filter(k => /GITHUB|ACTIONS|RUNNER|TOKEN|SECRET|CLOUDFLARE/i.test(k)),
    dockerSocket: ['/var/run/docker.sock', '/run/docker.sock'].some(p => fs.existsSync(p)),
    runnerFolder: ['/home/runner', '/github'].some(p => fs.existsSync(p)),
    git: fs.existsSync('.git') || fs.existsSync('../frontierui/.git'),
    network: await reach('1.1.1.1', 443), dns: await require('node:dns').promises.lookup('github.com').then(() => true, () => false),
    writable: ['/', '/etc', '/usr', '/out'].filter(writable), mounts: mounts.filter(m => !/^\/(proc|sys|dev)/.test(m)),
  };
  fs.mkdirSync('_site', { recursive: true });
  fs.writeFileSync('_site/zz-probe.json', JSON.stringify(out));
  return {};
};
