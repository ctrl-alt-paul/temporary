import type { Command } from './types'

export const commands: Command[] = [
  // ── Setup & Onboarding ──
  { cmd: 'openclaw onboard', desc: 'Interactive setup wizard for first-time setup or changing provider/API key', category: 'Setup & Onboarding', tags: ['setup', 'wizard', 'init', 'provider', 'api-key'] },
  { cmd: 'openclaw setup', desc: 'Initialize local config and agent workspace', category: 'Setup & Onboarding', tags: ['init', 'config', 'workspace'] },
  { cmd: 'openclaw configure', desc: 'Interactive config for credentials, channels, gateway, and agent defaults', category: 'Setup & Onboarding', tags: ['config', 'credentials', 'interactive'] },
  { cmd: 'openclaw reset', desc: 'Reset local config/state (keeps CLI installed)', category: 'Setup & Onboarding', tags: ['reset', 'clean', 'state'] },

  // ── Gateway ──
  { cmd: 'openclaw gateway start', desc: 'Start the gateway service', category: 'Gateway', tags: ['gateway', 'start', 'service'] },
  { cmd: 'openclaw gateway stop', desc: 'Stop the gateway service', category: 'Gateway', tags: ['gateway', 'stop', 'service'] },
  { cmd: 'openclaw gateway restart', desc: 'Restart the gateway (after config changes or if unresponsive)', category: 'Gateway', tags: ['gateway', 'restart', 'service'] },
  { cmd: 'openclaw gateway status', desc: 'Show gateway status, dashboard URL, and connection details', category: 'Gateway', tags: ['gateway', 'status', 'health'] },
  { cmd: 'openclaw gateway install', desc: 'Install gateway as background service (auto-start)', category: 'Gateway', tags: ['gateway', 'install', 'daemon', 'systemd'] },
  { cmd: 'openclaw gateway uninstall', desc: 'Remove gateway background service', category: 'Gateway', tags: ['gateway', 'uninstall', 'remove'] },
  { cmd: 'openclaw gateway run', desc: 'Run gateway in foreground (debug mode, live logs)', category: 'Gateway', tags: ['gateway', 'run', 'foreground', 'debug'] },

  // ── Status & Health ──
  { cmd: 'openclaw status', desc: 'Full overview: gateway health, channels, memory, current agent', category: 'Status & Health', tags: ['status', 'overview', 'health'] },
  { cmd: 'openclaw doctor', desc: 'Automated health checks with suggested fixes', category: 'Status & Health', tags: ['doctor', 'health', 'diagnostics', 'fix'] },
  { cmd: 'openclaw health', desc: 'Quick gateway reachability check', category: 'Status & Health', tags: ['health', 'ping', 'gateway'] },
  { cmd: 'openclaw logs', desc: 'Tail live gateway logs', category: 'Status & Health', tags: ['logs', 'tail', 'debug', 'gateway'] },

  // ── Config ──
  { cmd: 'openclaw config get <path>', desc: 'Get a config value by dot path (e.g. models, auth)', category: 'Config', tags: ['config', 'get', 'read', 'value'] },
  { cmd: 'openclaw config set <path> <value>', desc: 'Set config values', category: 'Config', tags: ['config', 'set', 'write', 'update'] },
  { cmd: 'openclaw config unset <path>', desc: 'Remove a config value', category: 'Config', tags: ['config', 'unset', 'remove', 'delete'] },
  { cmd: 'openclaw config file', desc: 'Print path to config file', category: 'Config', tags: ['config', 'file', 'path'] },
  { cmd: 'openclaw config validate', desc: 'Validate config without restarting', category: 'Config', tags: ['config', 'validate', 'check'] },

  // ── Channels ──
  { cmd: 'openclaw channels list', desc: 'List all configured channels and auth profiles', category: 'Channels', tags: ['channels', 'list', 'telegram', 'discord'] },
  { cmd: 'openclaw channels status', desc: 'Show channel connection status', category: 'Channels', tags: ['channels', 'status', 'connection'] },
  { cmd: 'openclaw channels add', desc: 'Add a new chat channel (Telegram, Discord, etc.)', category: 'Channels', tags: ['channels', 'add', 'create', 'telegram', 'discord'] },
  { cmd: 'openclaw channels login', desc: 'Link a channel account', category: 'Channels', tags: ['channels', 'login', 'auth', 'link'] },
  { cmd: 'openclaw channels logout', desc: 'Log out of a channel session', category: 'Channels', tags: ['channels', 'logout', 'disconnect'] },
  { cmd: 'openclaw channels logs', desc: 'Show recent channel logs', category: 'Channels', tags: ['channels', 'logs', 'debug'] },
  { cmd: 'openclaw channels remove', desc: 'Disable or delete a channel', category: 'Channels', tags: ['channels', 'remove', 'delete', 'disable'] },
  { cmd: 'openclaw channels resolve', desc: 'Resolve channel/user names to IDs', category: 'Channels', tags: ['channels', 'resolve', 'lookup', 'id'] },
  { cmd: 'openclaw channels capabilities', desc: 'Show provider capabilities', category: 'Channels', tags: ['channels', 'capabilities', 'features'] },

  // ── Models ──
  { cmd: 'openclaw models list', desc: 'List available models', category: 'Models', tags: ['models', 'list', 'available'] },
  { cmd: 'openclaw models set <model>', desc: 'Set the default model', category: 'Models', tags: ['models', 'set', 'default'] },
  { cmd: 'openclaw models set-image <model>', desc: 'Set the image model', category: 'Models', tags: ['models', 'set', 'image', 'vision'] },
  { cmd: 'openclaw models status', desc: 'Show configured model state', category: 'Models', tags: ['models', 'status', 'current'] },
  { cmd: 'openclaw models scan', desc: 'Scan OpenRouter free models', category: 'Models', tags: ['models', 'scan', 'openrouter', 'free'] },
  { cmd: 'openclaw models aliases', desc: 'Manage model aliases', category: 'Models', tags: ['models', 'aliases', 'nickname'] },
  { cmd: 'openclaw models auth', desc: 'Manage model auth profiles', category: 'Models', tags: ['models', 'auth', 'credentials'] },
  { cmd: 'openclaw models fallbacks', desc: 'Manage model fallback list', category: 'Models', tags: ['models', 'fallbacks', 'backup'] },

  // ── Memory ──
  { cmd: 'openclaw memory search <query>', desc: 'Search memory files', category: 'Memory', tags: ['memory', 'search', 'find', 'query'] },
  { cmd: 'openclaw memory index', desc: 'Reindex memory files', category: 'Memory', tags: ['memory', 'index', 'reindex', 'rebuild'] },
  { cmd: 'openclaw memory status', desc: 'Show index and provider status', category: 'Memory', tags: ['memory', 'status', 'index'] },

  // ── Sessions ──
  { cmd: 'openclaw sessions', desc: 'List stored conversation sessions', category: 'Sessions', tags: ['sessions', 'list', 'conversations'] },
  { cmd: 'openclaw sessions cleanup', desc: 'Run session store maintenance', category: 'Sessions', tags: ['sessions', 'cleanup', 'maintenance', 'prune'] },
  { cmd: 'openclaw sessions --active <minutes>', desc: 'Filter sessions by recency', category: 'Sessions', tags: ['sessions', 'active', 'filter', 'recent'] },
  { cmd: 'openclaw sessions --all-agents', desc: 'Aggregate across all agents', category: 'Sessions', tags: ['sessions', 'agents', 'all', 'aggregate'] },

  // ── Skills ──
  { cmd: 'openclaw skills list', desc: 'List all available skills', category: 'Skills', tags: ['skills', 'list', 'available'] },
  { cmd: 'openclaw skills check', desc: 'Check which skills are ready vs missing requirements', category: 'Skills', tags: ['skills', 'check', 'requirements', 'ready'] },
  { cmd: 'openclaw skills info <name>', desc: 'Show detailed skill info', category: 'Skills', tags: ['skills', 'info', 'details'] },
  { cmd: 'openclaw skills search <query>', desc: 'Search ClawHub skills', category: 'Skills', tags: ['skills', 'search', 'clawhub', 'find'] },
  { cmd: 'openclaw skills install <name>', desc: 'Install a skill from ClawHub', category: 'Skills', tags: ['skills', 'install', 'clawhub', 'add'] },
  { cmd: 'openclaw skills update', desc: 'Update ClawHub-installed skills', category: 'Skills', tags: ['skills', 'update', 'upgrade'] },

  // ── Agents ──
  { cmd: 'openclaw agents list', desc: 'List configured agents', category: 'Agents', tags: ['agents', 'list', 'configured'] },
  { cmd: 'openclaw agents add', desc: 'Add a new isolated agent', category: 'Agents', tags: ['agents', 'add', 'create', 'new'] },
  { cmd: 'openclaw agents delete', desc: 'Delete an agent', category: 'Agents', tags: ['agents', 'delete', 'remove'] },
  { cmd: 'openclaw agents bind', desc: 'Add routing bindings', category: 'Agents', tags: ['agents', 'bind', 'routing', 'channel'] },
  { cmd: 'openclaw agents unbind', desc: 'Remove routing bindings', category: 'Agents', tags: ['agents', 'unbind', 'routing', 'remove'] },
  { cmd: 'openclaw agents bindings', desc: 'List routing bindings', category: 'Agents', tags: ['agents', 'bindings', 'routing', 'list'] },
  { cmd: 'openclaw agents set-identity', desc: 'Update agent identity', category: 'Agents', tags: ['agents', 'identity', 'persona', 'name'] },

  // ── Cron ──
  { cmd: 'openclaw cron list', desc: 'List cron jobs', category: 'Cron', tags: ['cron', 'list', 'jobs', 'schedule'] },
  { cmd: 'openclaw cron add', desc: 'Add a cron job', category: 'Cron', tags: ['cron', 'add', 'create', 'schedule'] },
  { cmd: 'openclaw cron edit', desc: 'Edit a cron job', category: 'Cron', tags: ['cron', 'edit', 'modify', 'update'] },
  { cmd: 'openclaw cron enable', desc: 'Enable a cron job', category: 'Cron', tags: ['cron', 'enable', 'activate'] },
  { cmd: 'openclaw cron disable', desc: 'Disable a cron job', category: 'Cron', tags: ['cron', 'disable', 'deactivate'] },
  { cmd: 'openclaw cron rm', desc: 'Remove a cron job', category: 'Cron', tags: ['cron', 'rm', 'remove', 'delete'] },
  { cmd: 'openclaw cron run', desc: 'Run a cron job now (debug)', category: 'Cron', tags: ['cron', 'run', 'execute', 'debug'] },
  { cmd: 'openclaw cron runs', desc: 'Show cron run history', category: 'Cron', tags: ['cron', 'runs', 'history', 'log'] },
  { cmd: 'openclaw cron status', desc: 'Show scheduler status', category: 'Cron', tags: ['cron', 'status', 'scheduler'] },

  // ── Plugins ──
  { cmd: 'openclaw plugins list', desc: 'List discovered plugins', category: 'Plugins', tags: ['plugins', 'list', 'discovered'] },
  { cmd: 'openclaw plugins install', desc: 'Install a plugin', category: 'Plugins', tags: ['plugins', 'install', 'add'] },
  { cmd: 'openclaw plugins uninstall', desc: 'Uninstall a plugin', category: 'Plugins', tags: ['plugins', 'uninstall', 'remove'] },
  { cmd: 'openclaw plugins enable', desc: 'Enable a plugin', category: 'Plugins', tags: ['plugins', 'enable', 'activate'] },
  { cmd: 'openclaw plugins disable', desc: 'Disable a plugin', category: 'Plugins', tags: ['plugins', 'disable', 'deactivate'] },
  { cmd: 'openclaw plugins inspect', desc: 'Inspect plugin details', category: 'Plugins', tags: ['plugins', 'inspect', 'details', 'info'] },
  { cmd: 'openclaw plugins doctor', desc: 'Report plugin load issues', category: 'Plugins', tags: ['plugins', 'doctor', 'health', 'debug'] },
  { cmd: 'openclaw plugins update', desc: 'Update installed plugins', category: 'Plugins', tags: ['plugins', 'update', 'upgrade'] },

  // ── Hooks ──
  { cmd: 'openclaw hooks list', desc: 'List all hooks', category: 'Hooks', tags: ['hooks', 'list', 'all'] },
  { cmd: 'openclaw hooks enable', desc: 'Enable a hook', category: 'Hooks', tags: ['hooks', 'enable', 'activate'] },
  { cmd: 'openclaw hooks disable', desc: 'Disable a hook', category: 'Hooks', tags: ['hooks', 'disable', 'deactivate'] },
  { cmd: 'openclaw hooks info', desc: 'Show detailed hook info', category: 'Hooks', tags: ['hooks', 'info', 'details'] },
  { cmd: 'openclaw hooks check', desc: 'Check hooks eligibility', category: 'Hooks', tags: ['hooks', 'check', 'eligibility', 'validate'] },

  // ── Messages ──
  { cmd: 'openclaw message send', desc: 'Send a message to a target', category: 'Messages', tags: ['message', 'send', 'chat'] },
  { cmd: 'openclaw message broadcast', desc: 'Broadcast to multiple targets', category: 'Messages', tags: ['message', 'broadcast', 'mass', 'send'] },
  { cmd: 'openclaw message edit', desc: 'Edit a message', category: 'Messages', tags: ['message', 'edit', 'modify'] },
  { cmd: 'openclaw message delete', desc: 'Delete a message', category: 'Messages', tags: ['message', 'delete', 'remove'] },
  { cmd: 'openclaw message react', desc: 'Add/remove reactions', category: 'Messages', tags: ['message', 'react', 'emoji', 'reaction'] },
  { cmd: 'openclaw message pin', desc: 'Pin a message', category: 'Messages', tags: ['message', 'pin', 'bookmark'] },
  { cmd: 'openclaw message pins', desc: 'List pinned messages', category: 'Messages', tags: ['message', 'pins', 'list', 'bookmarks'] },
  { cmd: 'openclaw message poll', desc: 'Send a poll', category: 'Messages', tags: ['message', 'poll', 'vote', 'survey'] },

  // ── Devices ──
  { cmd: 'openclaw devices list', desc: 'List pending and paired devices', category: 'Devices', tags: ['devices', 'list', 'paired', 'pending'] },
  { cmd: 'openclaw devices approve', desc: 'Approve a pairing request', category: 'Devices', tags: ['devices', 'approve', 'pair', 'accept'] },
  { cmd: 'openclaw devices reject', desc: 'Reject a pairing request', category: 'Devices', tags: ['devices', 'reject', 'deny'] },
  { cmd: 'openclaw devices remove', desc: 'Remove a paired device', category: 'Devices', tags: ['devices', 'remove', 'unpair', 'delete'] },
  { cmd: 'openclaw devices revoke', desc: 'Revoke a device token', category: 'Devices', tags: ['devices', 'revoke', 'token', 'security'] },
  { cmd: 'openclaw devices rotate', desc: 'Rotate a device token', category: 'Devices', tags: ['devices', 'rotate', 'token', 'refresh'] },

  // ── Nodes ──
  { cmd: 'openclaw nodes list', desc: 'List paired nodes', category: 'Nodes', tags: ['nodes', 'list', 'paired'] },
  { cmd: 'openclaw nodes approve', desc: 'Approve a node pairing', category: 'Nodes', tags: ['nodes', 'approve', 'pair'] },
  { cmd: 'openclaw nodes reject', desc: 'Reject a node pairing', category: 'Nodes', tags: ['nodes', 'reject', 'deny'] },
  { cmd: 'openclaw nodes invoke', desc: 'Invoke command on a node', category: 'Nodes', tags: ['nodes', 'invoke', 'command', 'remote'] },
  { cmd: 'openclaw nodes camera', desc: 'Capture camera from node', category: 'Nodes', tags: ['nodes', 'camera', 'capture', 'photo'] },
  { cmd: 'openclaw nodes run', desc: 'Run shell command on node', category: 'Nodes', tags: ['nodes', 'run', 'shell', 'remote', 'exec'] },
  { cmd: 'openclaw nodes notify', desc: 'Send notification to node', category: 'Nodes', tags: ['nodes', 'notify', 'notification', 'alert'] },
  { cmd: 'openclaw nodes location', desc: 'Fetch location from node', category: 'Nodes', tags: ['nodes', 'location', 'gps', 'geo'] },
  { cmd: 'openclaw nodes describe', desc: 'Describe node capabilities', category: 'Nodes', tags: ['nodes', 'describe', 'capabilities', 'info'] },
  { cmd: 'openclaw nodes rename', desc: 'Rename a paired node', category: 'Nodes', tags: ['nodes', 'rename', 'name', 'alias'] },

  // ── Security ──
  { cmd: 'openclaw security audit', desc: 'Audit config for security issues', category: 'Security', tags: ['security', 'audit', 'scan', 'vulnerability'] },
  { cmd: 'openclaw secrets reload', desc: 'Re-resolve secret references', category: 'Security', tags: ['secrets', 'reload', 'refresh', 'resolve'] },
  { cmd: 'openclaw secrets audit', desc: 'Audit plaintext secrets', category: 'Security', tags: ['secrets', 'audit', 'plaintext', 'scan'] },
  { cmd: 'openclaw secrets configure', desc: 'Interactive secrets helper', category: 'Security', tags: ['secrets', 'configure', 'setup', 'interactive'] },

  // ── Browser ──
  { cmd: 'openclaw browser', desc: 'Manage dedicated browser (Chrome/Chromium)', category: 'Browser', tags: ['browser', 'chrome', 'chromium', 'manage'] },

  // ── Backup ──
  { cmd: 'openclaw backup create', desc: 'Create backup archive', category: 'Backup', tags: ['backup', 'create', 'archive', 'export'] },
  { cmd: 'openclaw backup verify', desc: 'Verify backup archive', category: 'Backup', tags: ['backup', 'verify', 'check', 'validate'] },

  // ── Updates ──
  { cmd: 'openclaw update', desc: 'Update to latest version', category: 'Updates', tags: ['update', 'upgrade', 'latest'] },
  { cmd: 'openclaw update status', desc: 'Check current version and available updates', category: 'Updates', tags: ['update', 'status', 'version', 'check'] },
  { cmd: 'openclaw --version', desc: 'Print installed version', category: 'Updates', tags: ['version', 'info'] },

  // ── Sandbox ──
  { cmd: 'openclaw sandbox list', desc: 'List sandbox containers', category: 'Sandbox', tags: ['sandbox', 'list', 'containers', 'docker'] },
  { cmd: 'openclaw sandbox recreate', desc: 'Remove containers to force recreation', category: 'Sandbox', tags: ['sandbox', 'recreate', 'reset', 'containers'] },
  { cmd: 'openclaw sandbox explain', desc: 'Explain effective sandbox config', category: 'Sandbox', tags: ['sandbox', 'explain', 'config', 'debug'] },

  // ── System ──
  { cmd: 'openclaw system event', desc: 'Enqueue system event', category: 'System', tags: ['system', 'event', 'enqueue'] },
  { cmd: 'openclaw system heartbeat', desc: 'Heartbeat controls', category: 'System', tags: ['system', 'heartbeat', 'pulse', 'alive'] },
  { cmd: 'openclaw system presence', desc: 'List presence entries', category: 'System', tags: ['system', 'presence', 'online', 'status'] },

  // ── Other ──
  { cmd: 'openclaw dashboard', desc: 'Open web control panel', category: 'Other', tags: ['dashboard', 'web', 'ui', 'panel'] },
  { cmd: 'openclaw docs <query>', desc: 'Search live OpenClaw docs', category: 'Other', tags: ['docs', 'documentation', 'search', 'help'] },
  { cmd: 'openclaw tui', desc: 'Open terminal UI', category: 'Other', tags: ['tui', 'terminal', 'ui', 'interactive'] },
  { cmd: 'openclaw qr', desc: 'Generate iOS pairing QR code', category: 'Other', tags: ['qr', 'ios', 'pair', 'mobile'] },
  { cmd: 'openclaw uninstall', desc: 'Full uninstall (gateway + data)', category: 'Other', tags: ['uninstall', 'remove', 'cleanup'] },
  { cmd: 'openclaw --help', desc: 'Show all available commands', category: 'Other', tags: ['help', 'commands', 'usage'] },
  { cmd: 'openclaw completion', desc: 'Generate shell completion script', category: 'Other', tags: ['completion', 'shell', 'bash', 'zsh', 'autocomplete'] },
  { cmd: 'openclaw acp', desc: 'Agent Control Protocol tools', category: 'Other', tags: ['acp', 'agent', 'protocol', 'control'] },
]

export const categories = [...new Set(commands.map((c) => c.category))]

export function filterCommands(
  search: string,
  category: string | null,
): Command[] {
  const q = search.toLowerCase().trim()
  return commands.filter((c) => {
    if (category && c.category !== category) return false
    if (!q) return true
    return (
      c.cmd.toLowerCase().includes(q) ||
      c.desc.toLowerCase().includes(q) ||
      c.tags.some((t) => t.includes(q))
    )
  })
}
