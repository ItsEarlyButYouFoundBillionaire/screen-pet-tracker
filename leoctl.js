#!/usr/bin/env node
// leoctl — change LEO's categorization from the terminal, any time.
// The running app picks changes up live (it watches config.json).
//
//   node leoctl.js app "Grok Bot" work        # app → work|distraction|neutral
//   node leoctl.js domain reddit.com distraction
//   node leoctl.js remove app "Grok Bot"      # back to built-in rules
//   node leoctl.js list                       # show all overrides
const fs = require('fs');
const path = require('path');
const os = require('os');

const CONFIG = path.join(os.homedir(), '.leo', 'config.json');
const CATS = ['work', 'distraction', 'neutral'];

function load() {
  try { return JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch { return {}; }
}
function save(c) {
  fs.writeFileSync(CONFIG + '.tmp', JSON.stringify(c, null, 2));
  fs.renameSync(CONFIG + '.tmp', CONFIG);
}

const [, , cmd, ...args] = process.argv;
const c = load();
c.apps = c.apps || {}; c.domains = c.domains || {};

if (cmd === 'app' || cmd === 'domain') {
  const cat = args[args.length - 1];
  const name = args.slice(0, -1).join(' ');
  if (!name || !CATS.includes(cat)) {
    console.error(`usage: leoctl ${cmd} <name> <${CATS.join('|')}>`); process.exit(1);
  }
  c[cmd + 's'][name] = cat;
  save(c);
  console.log(`🦁 ${cmd} "${name}" → ${cat}`);
} else if (cmd === 'remove') {
  const kind = args[0] + 's';
  const name = args.slice(1).join(' ');
  if (!['apps', 'domains'].includes(kind) || !name) {
    console.error('usage: leoctl remove app|domain <name>'); process.exit(1);
  }
  delete c[kind][name];
  save(c);
  console.log(`🦁 removed override for "${name}" — built-in rules apply again`);
} else if (cmd === 'list') {
  console.log('🦁 app overrides:');
  for (const [k, v] of Object.entries(c.apps)) console.log(`   ${k} → ${v}`);
  console.log('🦁 domain overrides:');
  for (const [k, v] of Object.entries(c.domains)) console.log(`   ${k} → ${v}`);
} else {
  console.log('usage: leoctl app <name> <cat> | domain <name> <cat> | remove app|domain <name> | list');
}
