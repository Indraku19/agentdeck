import { profileIds, profilePaths, candidateEnvironment } from '../core/profiles.ts';

export function shellQuote(value: string): string {
  if (value.includes('\0') || /[\r\n]/.test(value)) throw new Error('Multiline shell arguments not supported');
  return "'" + value.replaceAll("'", "'\\''") + "'";
}

export function candidateCommand(root: string, id: string, agy: string, options: { cwd?: string; promptFile?: string } = {}) {
  if (!agy.startsWith('/')) throw new Error('An absolute agy executable is required');
  const env = candidateEnvironment(root, id, {});
  const readPrompt = options.promptFile ? `agentdeck_prompt=$(/bin/cat ${shellQuote(options.promptFile)}) && ` : '';
  const prompt = options.promptFile ? ' --prompt-interactive "$agentdeck_prompt"' : '';
  return `cd ${shellQuote(options.cwd ?? profilePaths(root, id).workspace)} && ${readPrompt}exec /usr/bin/env -i ${Object.entries(env).map(([k,v]) => `${k}=${shellQuote(v)}`).join(' ')} ${shellQuote(agy)}${prompt}`;
}

export function providerLoginCommand(
  root: string,
  id: string,
  binary: string,
  args: string[],
  options: { cwd?: string } = {},
) {
  if (!binary.startsWith('/')) throw new Error('An absolute CLI executable is required');
  const env = candidateEnvironment(root, id, {});
  const argStr = args.map(shellQuote).join(' ');
  return `cd ${shellQuote(options.cwd ?? profilePaths(root, id).workspace)} && exec /usr/bin/env -i ${Object.entries(env).map(([k,v]) => `${k}=${shellQuote(v)}`).join(' ')} ${shellQuote(binary)}${argStr ? ` ${argStr}` : ''}`;
}

export function plan(root: string, agy: string) {
  return {
    status: 'EXPERIMENTAL_NOT_AUTH_ISOLATED',
    warning: 'Separate HOME does not isolate Keychain. Review docs/research/two-account-protocol.md before login. No commands have been executed. cmux may require the caller to run inside its terminal; do not weaken socket access.',
    profiles: profileIds.map(id => {
      const cwd = profilePaths(root, id).workspace;
      const command = candidateCommand(root, id, agy);
      return { id, cwd, command, cmuxArguments: ['new-workspace', '--name', `AgentDeck PoC ${id} (unverified)`, '--cwd', cwd, '--command', command] };
    }),
  };
}
