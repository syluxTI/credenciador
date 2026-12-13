import { AGENT_PORT, AGENT_VERSION } from './local-agent';
import agentSource from './horsepass-agent.ps1?raw';
import launcherSource from './horsepass-launcher.ps1?raw';
import setupSource from './horsepass-setup.ps1?raw';

export const LAUNCHER_FILE_NAME = 'HorsePass-Impressao.cmd';
export const LAUNCHER_PROFILE_DIR = 'C:\\HorsePassImpressao';
export const BROTHER_DRIVER_URL = 'https://download.brother.com/welcome/dlfp101277/bsq16aw1101cptb.exe';

const fill = (source: string, values: Record<string, string>): string =>
  Object.entries(values).reduce((text, [key, value]) => text.split(`__${key}__`).join(value), source);

export function windowsLauncherScript(origin: string): string {
  const agent = fill(agentSource, { AGENT_VERSION, AGENT_PORT: String(AGENT_PORT), AGENT_ORIGINS: origin });
  const setup = fill(setupSource, { DRIVER_URL: BROTHER_DRIVER_URL });
  const powershell = fill(launcherSource, {
    AGENT_SOURCE: agent,
    SETUP_SOURCE: setup,
    MIRANTE_URL: `${origin}/credenciamento/impressao`,
    MIRANTE_PROFILE: LAUNCHER_PROFILE_DIR,
  });
  const header = [
    '<# :',
    '@echo off',
    'set "MIRANTE_SELF=%~f0"',
    'set "MIRANTE_MODE="',
    'powershell -NoProfile -ExecutionPolicy Bypass -Command "Invoke-Expression ([System.IO.File]::ReadAllText($env:MIRANTE_SELF))"',
    'exit /b %errorlevel%',
    '#>',
  ];
  return `${[...header, ...powershell.split(/\r?\n/)].join('\r\n')}\r\n`;
}

export function downloadWindowsLauncher(origin: string = window.location.origin): void {
  const blob = new Blob([windowsLauncherScript(origin)], { type: 'application/octet-stream' });
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href;
  link.download = LAUNCHER_FILE_NAME;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1_000);
}
